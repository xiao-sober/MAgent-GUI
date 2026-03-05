import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { shell } from 'electron';

import { logger } from '@main/logger';
import * as env from '@main/env';
import type { ConversationWithSoM } from '@main/shared/types';

import {
  ensureKBDirsExist,
  extFromMime,
  resolveKBDirs,
  safePathPart,
} from './kbPaths';
import { knowledgeBaseBridge } from './knowledgeBaseBridge';

type KBRunStatus = 'running' | 'end' | 'error' | 'user_stopped';

export type KnowledgeBaseStatus = {
  enabled: boolean;
  rootDir: string;
  autoLearn: boolean;
  pendingWrites: number;
  pendingIngests: number;
  lastError?: string;
  python?: {
    running: boolean;
    lastError?: string;
    index?: {
      ready?: boolean;
      docsCount?: number;
      dim?: number;
      model?: string;
    };
  };
  activeRun?: {
    sessionId: string;
    runId: string;
    runDir: string;
    startedAtMs: number;
    nextConversationSeq: number;
    nextStepSeq: number;
  };
};

type ActiveRun = {
  sessionId: string;
  runId: string;
  runDir: string;
  startedAtMs: number;
  instructionText: string;
  operator: string;
  nextConversationSeq: number;
  nextStepSeq: number;
  lastScreenshot?: {
    relPath: string;
    mime: string;
    screenshotContext?: unknown;
  };
};

function toRelPath(rootDir: string, absPath: string) {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

function nowMs() {
  return Date.now();
}

async function writeJson(filePath: string, obj: unknown) {
  await fs.writeFile(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

async function appendJsonl(filePath: string, obj: unknown) {
  await fs.appendFile(filePath, `${JSON.stringify(obj)}\n`, 'utf8');
}

export class KnowledgeBaseService {
  private static instance: KnowledgeBaseService;

  private initialized = false;
  private lastError: string | null = null;
  private dirs = resolveKBDirs();

  private activeRun: ActiveRun | null = null;

  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;

  private ingestChain: Promise<void> = Promise.resolve();
  private pendingIngests = 0;

  private constructor() {}

  public static getInstance(): KnowledgeBaseService {
    if (!KnowledgeBaseService.instance) {
      KnowledgeBaseService.instance = new KnowledgeBaseService();
    }
    return KnowledgeBaseService.instance;
  }

  private setLastError(error: unknown) {
    this.lastError = error instanceof Error ? error.message : String(error);
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.dirs = resolveKBDirs();

    try {
      await ensureKBDirsExist(this.dirs);
      const schemaPath = path.join(this.dirs.metaDir, 'schema.json');
      await fs
        .access(schemaPath)
        .catch(async () =>
          writeJson(schemaPath, {
            schema_version: 1,
            created_at_ms: nowMs(),
            embed_model: env.kbEmbedModel,
            embed_dim: env.kbEmbedDim ?? null,
          }),
        );
      this.initialized = true;
      this.lastError = null;
      logger.info('[KB] init ok', { rootDir: this.dirs.rootDir });
    } catch (error) {
      this.setLastError(error);
      logger.error('[KB] init failed', error);
      this.initialized = false;
    }
  }

  public getStatus(): KnowledgeBaseStatus {
    const activeRun = this.activeRun
      ? {
          sessionId: this.activeRun.sessionId,
          runId: this.activeRun.runId,
          runDir: this.activeRun.runDir,
          startedAtMs: this.activeRun.startedAtMs,
          nextConversationSeq: this.activeRun.nextConversationSeq,
          nextStepSeq: this.activeRun.nextStepSeq,
        }
      : undefined;

    return {
      enabled: this.initialized,
      rootDir: this.dirs.rootDir,
      autoLearn: env.kbAutoLearn,
      pendingWrites: this.pendingWrites,
      pendingIngests: this.pendingIngests,
      lastError: this.lastError || undefined,
      python: {
        running: true,
        lastError: knowledgeBaseBridge.getLastError() || undefined,
      },
      activeRun,
    };
  }

  private enqueueWrite(write: () => Promise<void>) {
    this.pendingWrites += 1;
    this.writeChain = this.writeChain
      .then(async () => {
        await write();
        this.lastError = null;
      })
      .catch((error) => {
        this.setLastError(error);
        logger.error('[KB] write failed:', error);
      })
      .finally(() => {
        this.pendingWrites -= 1;
      });
  }

  public async flushWrites() {
    await this.writeChain;
  }

  private enqueueIngest(task: () => Promise<void>) {
    this.pendingIngests += 1;
    this.ingestChain = this.ingestChain
      .then(async () => {
        await task();
      })
      .catch((error) => {
        this.setLastError(error);
        logger.error('[KB] ingest failed:', error);
      })
      .finally(() => {
        this.pendingIngests -= 1;
      });
  }

  public async beginLiveRun(params: {
    sessionId: string;
    instructionText: string;
    operator: string;
    startedAtMs?: number;
  }) {
    await this.init();
    if (!this.initialized) return null;

    const startedAtMs = params.startedAtMs ?? nowMs();
    const sessionPart = safePathPart(params.sessionId || 'session');
    const runId = `${startedAtMs}-${crypto.randomUUID()}`;
    const runDir = path.join(
      this.dirs.rawDir,
      'sessions',
      sessionPart,
      'runs',
      runId,
    );

    try {
      await fs.mkdir(runDir, { recursive: true });
      await Promise.all(
        [
          path.join(runDir, 'screenshots'),
          path.join(runDir, 'som'),
        ].map((d) => fs.mkdir(d, { recursive: true })),
      );

      const runJsonPath = path.join(runDir, 'run.json');
      await writeJson(runJsonPath, {
        schema_version: 1,
        session_id: params.sessionId,
        run_id: runId,
        instruction_text: params.instructionText,
        operator: params.operator,
        started_at_ms: startedAtMs,
        ended_at_ms: null,
        status: 'running',
        created_at_ms: nowMs(),
      });

      // Create files (append-only).
      await fs.writeFile(path.join(runDir, 'conversations.jsonl'), '', 'utf8');
      await fs.writeFile(path.join(runDir, 'steps.jsonl'), '', 'utf8');

      this.activeRun = {
        sessionId: params.sessionId,
        runId,
        runDir,
        startedAtMs,
        instructionText: params.instructionText,
        operator: params.operator,
        nextConversationSeq: 0,
        nextStepSeq: 0,
      };

      logger.info('[KB] beginLiveRun', {
        sessionId: params.sessionId,
        runId,
        runDir,
      });

      return { runId, runDir };
    } catch (error) {
      this.setLastError(error);
      logger.error('[KB] beginLiveRun failed:', error);
      this.activeRun = null;
      return null;
    }
  }

  public appendConversations(conversations: ConversationWithSoM[]) {
    if (!this.activeRun) return;
    if (!conversations?.length) return;

    const run = this.activeRun;
    const rootDir = this.dirs.rootDir;
    const conversationsPath = path.join(run.runDir, 'conversations.jsonl');
    const stepsPath = path.join(run.runDir, 'steps.jsonl');

    this.enqueueWrite(async () => {
      for (const conv of conversations) {
        run.nextConversationSeq += 1;
        const seq = run.nextConversationSeq;

        const role = conv.from === 'human' ? 'human' : 'gpt';
        const valueText = conv.value ?? '';
        const valueIsImage = valueText === '<image>';

        const screenshotContext = (conv as any).screenshotContext || null;
        const screenshotMime =
          (screenshotContext as any)?.mime || run.lastScreenshot?.mime || null;

        let screenshotRelPath: string | null = null;
        if (valueIsImage && conv.screenshotBase64) {
          const ext = extFromMime(screenshotMime);
          const fileName = `${String(seq).padStart(6, '0')}.${ext}`;
          const absPath = path.join(run.runDir, 'screenshots', fileName);
          const buffer = Buffer.from(conv.screenshotBase64, 'base64');
          await fs.writeFile(absPath, Uint8Array.from(buffer));
          screenshotRelPath = toRelPath(rootDir, absPath);

          run.lastScreenshot = {
            relPath: screenshotRelPath,
            mime: screenshotMime || 'image/jpeg',
            screenshotContext,
          };
        }

        let somRelPath: string | null = null;
        if (conv.screenshotBase64WithElementMarker) {
          const ext = extFromMime(screenshotMime);
          const fileName = `${String(seq).padStart(6, '0')}.${ext}`;
          const absPath = path.join(run.runDir, 'som', fileName);
          const buffer = Buffer.from(conv.screenshotBase64WithElementMarker, 'base64');
          await fs.writeFile(absPath, Uint8Array.from(buffer));
          somRelPath = toRelPath(rootDir, absPath);
        }

        const predictionParsed = (conv as any).predictionParsed || null;

        await appendJsonl(conversationsPath, {
          seq_in_run: seq,
          role,
          value_text: valueIsImage ? '<image>' : valueText,
          value_is_image: valueIsImage,
          timing: conv.timing ?? null,
          screenshot_context: screenshotContext,
          screenshot_mime: screenshotMime,
          screenshot_rel_path: screenshotRelPath,
          som_rel_path: somRelPath,
          prediction_parsed: predictionParsed,
          created_at_ms: nowMs(),
        });

        // Step doc (one per gpt message with parsed predictions).
        if (role === 'gpt' && Array.isArray(predictionParsed) && predictionParsed.length > 0) {
          run.nextStepSeq += 1;
          const stepSeq = run.nextStepSeq;

          await appendJsonl(stepsPath, {
            doc_id: `step:${run.sessionId}:${run.runId}:${stepSeq}`,
            session_id: run.sessionId,
            run_id: run.runId,
            run_dir_rel: toRelPath(rootDir, run.runDir),
            run_started_at_ms: run.startedAtMs,
            operator: run.operator,
            instruction_text: run.instructionText,
            step_seq: stepSeq,
            assistant_summary: valueText,
            actions: predictionParsed,
            before_image_rel_path: run.lastScreenshot?.relPath ?? null,
            before_image_mime: run.lastScreenshot?.mime ?? null,
            som_rel_path: somRelPath,
            screenshot_context: run.lastScreenshot?.screenshotContext ?? null,
            timing: conv.timing ?? null,
            created_at_ms: nowMs(),
          });
        }
      }
    });
  }

  public async endActiveRun(params: {
    status: KBRunStatus;
    endedAtMs?: number;
  }) {
    if (!this.activeRun) return;
    const run = this.activeRun;
    this.activeRun = null;

    const endedAtMs = params.endedAtMs ?? nowMs();
    await this.flushWrites();

    const runJsonPath = path.join(run.runDir, 'run.json');
    try {
      const runJsonRaw = await fs.readFile(runJsonPath, 'utf8');
      const runJson = JSON.parse(runJsonRaw);
      runJson.ended_at_ms = endedAtMs;
      runJson.status = params.status;
      runJson.updated_at_ms = nowMs();
      await writeJson(runJsonPath, runJson);
    } catch (error) {
      this.setLastError(error);
      logger.error('[KB] endActiveRun update run.json failed:', error);
    }

    if (!env.kbAutoLearn) return;

    // Non-blocking ingestion (queued).
    this.enqueueIngest(async () => {
      try {
        const resp = await knowledgeBaseBridge.ingestRun(run.runDir);
        logger.info('[KB] ingestRun ok', { runId: run.runId, ...resp });
      } catch (error) {
        this.setLastError(error);
        logger.error('[KB] ingestRun failed', error);
      }
    });
  }

  public async search(params: {
    text: string;
    imageDataUri?: string;
    topK?: number;
  }) {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    const text = String(params.text || '').trim();
    if (!text && !params.imageDataUri) {
      return { results: [] as any[] };
    }
    return await knowledgeBaseBridge.search({
      text,
      image_data_uri: params.imageDataUri,
      top_k: params.topK,
    } as any);
  }

  public async rebuildIndex() {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    return await knowledgeBaseBridge.rebuild();
  }

  public async revealRoot() {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    return await shell.openPath(this.dirs.rootDir);
  }

  public async readArtifactAsBase64(params: { relPath: string }) {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    const relPath = String(params.relPath || '').replace(/\\/g, '/');
    if (!relPath) throw new Error('relPath is required');

    const absPath = path.resolve(this.dirs.rootDir, relPath);
    // Basic path traversal protection.
    const rootResolved = path.resolve(this.dirs.rootDir);
    const rel = path.relative(rootResolved, absPath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Invalid relPath');
    }

    const buffer = await fs.readFile(absPath);
    const ext = path.extname(absPath).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg';
    return { base64: buffer.toString('base64'), mime };
  }

  public dispose() {
    this.activeRun = null;
    knowledgeBaseBridge.dispose();
  }
}

export const knowledgeBaseService = KnowledgeBaseService.getInstance();
