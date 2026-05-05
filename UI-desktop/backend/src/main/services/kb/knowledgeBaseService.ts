import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { shell } from 'electron';

import { logger } from '@main/logger';
import * as env from '@main/env';
import type { ConversationWithSoM } from '@main/shared/types';
import type { PredictionParsed } from '@ui-tars/shared/types';

import {
  buildArtifactRelPath,
  getExtByMime,
  resolveArtifactRoot,
} from '@main/services/records/artifactStorage';
import { deterministicUuid } from '@main/services/records/ids';
import {
  recordsService,
  type RecordsKnowledgeBaseRun,
} from '@main/services/records/recordsService';

import {
  ensureKBDirsExist,
  extFromMime,
  isPathInsideRoot,
  resolveKBDirs,
  safePathPart,
} from './kbPaths';
import { knowledgeBaseBridge } from './knowledgeBaseBridge';

type KBRunStatus = 'running' | 'end' | 'error' | 'user_stopped';

type SharedRunRef = {
  runId: string;
  runSeq: number;
};

type KBConversationDoc = {
  seq_in_run: number;
  role: 'human' | 'gpt';
  value_text: string;
  value_is_image: boolean;
  timing: {
    start: number;
    end: number;
    cost: number;
  } | null;
  screenshot_context: Record<string, unknown> | null;
  screenshot_mime: string | null;
  screenshot_rel_path: string | null;
  som_rel_path: string | null;
  prediction_parsed: PredictionParsed[] | null;
  created_at_ms: number;
};

type KBStepDoc = {
  doc_id: string;
  doc_type?: 'step' | 'chunk';
  session_id: string;
  run_id: string;
  run_dir_rel: string;
  run_started_at_ms: number;
  operator: string;
  instruction_text: string;
  step_seq: number;
  step_seq_start?: number;
  step_seq_end?: number;
  assistant_summary: string;
  actions: PredictionParsed[];
  before_image_rel_path: string | null;
  before_image_mime: string | null;
  som_rel_path: string | null;
  screenshot_context: Record<string, unknown> | null;
  timing: {
    start: number;
    end: number;
    cost: number;
  } | null;
  context_text?: string | null;
  created_at_ms: number;
};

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
  sharedRun?: SharedRunRef;
  nextConversationSeq: number;
  nextStepSeq: number;
  lastScreenshot?: {
    relPath: string;
    mime: string;
    screenshotContext?: unknown;
  };
};

const MIN_STEPS_PER_CHUNK = 2;
const MAX_STEPS_PER_CHUNK = 4;
const MAX_CHUNK_SUMMARY_LENGTH = 900;
const PHASE_TRANSITIONS_THAT_SPLIT = new Set([
  'terminal',
  'navigate->input',
  'navigate->inspect',
  'input->inspect',
  'input->navigate',
  'inspect->input',
  'confirm->navigate',
]);

function toRelPath(rootDir: string, absPath: string) {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

function nowMs() {
  return Date.now();
}

const RECORDS_ARTIFACT_REF_PREFIX = 'records://';

async function writeJson(filePath: string, obj: unknown) {
  await fs.writeFile(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

async function appendJsonl(filePath: string, obj: unknown) {
  await fs.appendFile(filePath, `${JSON.stringify(obj)}\n`, 'utf8');
}

async function writeJsonl(filePath: string, items: unknown[]) {
  const body = items.length
    ? `${items.map((item) => JSON.stringify(item)).join('\n')}\n`
    : '';
  await fs.writeFile(filePath, body, 'utf8');
}

async function readJsonl<T>(filePath: string) {
  const raw = await fs.readFile(filePath, 'utf8').catch(() => '');
  if (!raw.trim()) {
    return [] as T[];
  }

  const rows: T[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed) as T);
    } catch (error) {
      logger.warn('[KB] skip invalid JSONL line', {
        filePath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return rows;
}

function toRecordsArtifactRef(relPath: string) {
  return `${RECORDS_ARTIFACT_REF_PREFIX}${relPath.replace(/\\/g, '/')}`;
}

function getRunDirName(runId: string, sharedRun?: SharedRunRef) {
  if (!sharedRun) return runId;
  return `${String(sharedRun.runSeq).padStart(6, '0')}-${runId}`;
}

function toKBRunStatus(status: string): KBRunStatus {
  if (status === 'error') return 'error';
  if (status === 'user_stopped') return 'user_stopped';
  if (status === 'end') return 'end';
  return 'running';
}

function resolveArtifactRef(rootDir: string, relPath: string) {
  const absPath = path.resolve(rootDir, relPath);
  if (!isPathInsideRoot(rootDir, absPath)) {
    throw new Error('Invalid relPath');
  }
  return absPath;
}

function normalizeText(value: string | null | undefined) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(value: string, maxLength: number) {
  const normalized = normalizeText(value);
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function extractActionTypes(actions: unknown) {
  if (!Array.isArray(actions)) {
    return [] as string[];
  }

  return actions
    .map((action) => {
      if (!action || typeof action !== 'object') {
        return '';
      }
      return normalizeText((action as Record<string, unknown>).action_type as string);
    })
    .filter(Boolean);
}

function inferChunkPhase(step: KBStepDoc) {
  const actionTypes = new Set(extractActionTypes(step.actions));
  const summary = normalizeText(step.assistant_summary).toLowerCase();

  if (actionTypes.has('finished') || actionTypes.has('call_user')) {
    return 'terminal';
  }

  if (
    actionTypes.has('type') ||
    actionTypes.has('select') ||
    actionTypes.has('hotkey') ||
    actionTypes.has('drag')
  ) {
    return 'input';
  }

  if (actionTypes.has('scroll') || actionTypes.has('hover')) {
    return 'inspect';
  }

  if (
    actionTypes.has('click') ||
    actionTypes.has('double_click') ||
    actionTypes.has('right_click')
  ) {
    if (
      /(open|enter|goto|go to|navigate|switch|tab|page|打开|进入|跳转|切换|页面|菜单|窗口)/i.test(
        summary,
      )
    ) {
      return 'navigate';
    }
    if (/(save|submit|confirm|apply|保存|提交|确认|应用)/i.test(summary)) {
      return 'confirm';
    }
    return 'interact';
  }

  return 'generic';
}

function getStepTimestamp(step: KBStepDoc) {
  return (
    step.timing?.end ??
    step.timing?.start ??
    step.created_at_ms ??
    step.run_started_at_ms ??
    0
  );
}

function buildStepContextMap(conversations: KBConversationDoc[]) {
  const contextByStep = new Map<number, string>();
  let lastHuman = '';
  let currentStep = 0;

  for (const conversation of conversations) {
    if (
      conversation.role === 'human' &&
      !conversation.value_is_image &&
      normalizeText(conversation.value_text) &&
      conversation.value_text !== '<image>'
    ) {
      lastHuman = normalizeText(conversation.value_text);
    }

    if (
      conversation.role === 'gpt' &&
      Array.isArray(conversation.prediction_parsed) &&
      conversation.prediction_parsed.length > 0
    ) {
      currentStep += 1;
      if (lastHuman) {
        contextByStep.set(currentStep, lastHuman);
      }
    }
  }

  return contextByStep;
}

function buildChunkSummary(steps: KBStepDoc[]) {
  const summaries = [
    ...new Set(
      steps
        .map((step) => normalizeText(step.assistant_summary))
        .filter(Boolean)
        .slice(0, 8),
    ),
  ];
  if (!summaries.length) {
    const actionSummary = [
      ...new Set(
        steps.flatMap((step) => extractActionTypes(step.actions)).filter(Boolean),
      ),
    ].join(' -> ');
    return truncateText(actionSummary, MAX_CHUNK_SUMMARY_LENGTH);
  }

  return truncateText(
    summaries.join(' -> '),
    MAX_CHUNK_SUMMARY_LENGTH,
  );
}

function pickRepresentativeStep(steps: KBStepDoc[]) {
  return (
    [...steps]
      .reverse()
      .find(
        (step) =>
          !!step.som_rel_path ||
          !!step.before_image_rel_path ||
          normalizeText(step.assistant_summary),
      ) || steps[steps.length - 1]
  );
}

function shouldSplitSemanticChunk(currentSteps: KBStepDoc[], nextStep?: KBStepDoc) {
  const lastStep = currentSteps[currentSteps.length - 1];
  if (!lastStep) {
    return false;
  }

  if (!nextStep) {
    return true;
  }

  if (currentSteps.length >= MAX_STEPS_PER_CHUNK) {
    return true;
  }

  if (currentSteps.length < MIN_STEPS_PER_CHUNK) {
    return false;
  }

  const gapMs = Math.abs(getStepTimestamp(nextStep) - getStepTimestamp(lastStep));
  if (gapMs > 45_000) {
    return true;
  }

  const currentSummarySize = currentSteps.reduce(
    (sum, step) => sum + normalizeText(step.assistant_summary).length,
    0,
  );
  if (currentSummarySize > 720) {
    return true;
  }

  const lastPhase = inferChunkPhase(lastStep);
  const nextPhase = inferChunkPhase(nextStep);
  if (lastPhase === 'terminal') {
    return true;
  }

  if (
    lastPhase !== nextPhase &&
    PHASE_TRANSITIONS_THAT_SPLIT.has(`${lastPhase}->${nextPhase}`)
  ) {
    return true;
  }

  return false;
}

function buildChunkDocs(params: {
  conversations: KBConversationDoc[];
  steps: KBStepDoc[];
}) {
  const steps = [...params.steps].sort((left, right) => left.step_seq - right.step_seq);
  if (!steps.length) {
    return [] as KBStepDoc[];
  }

  const contextByStep = buildStepContextMap(params.conversations);
  const chunkDocs: KBStepDoc[] = [];
  let bucket: KBStepDoc[] = [];

  const pushChunk = (stepsInChunk: KBStepDoc[]) => {
    if (!stepsInChunk.length) {
      return;
    }

    const firstStep = stepsInChunk[0]!;
    const lastStep = stepsInChunk[stepsInChunk.length - 1]!;
    const representativeStep = pickRepresentativeStep(stepsInChunk);
    const startStepSeq = firstStep.step_seq;
    const endStepSeq = lastStep.step_seq;

    chunkDocs.push({
      doc_id: `chunk:${firstStep.session_id}:${firstStep.run_id}:${startStepSeq}-${endStepSeq}`,
      doc_type: 'chunk',
      session_id: firstStep.session_id,
      run_id: firstStep.run_id,
      run_dir_rel: firstStep.run_dir_rel,
      run_started_at_ms: firstStep.run_started_at_ms,
      operator: firstStep.operator,
      instruction_text: firstStep.instruction_text,
      step_seq: startStepSeq,
      step_seq_start: startStepSeq,
      step_seq_end: endStepSeq,
      assistant_summary: buildChunkSummary(stepsInChunk),
      actions: stepsInChunk
        .flatMap((step) => (Array.isArray(step.actions) ? step.actions : []))
        .slice(0, 24),
      before_image_rel_path: representativeStep.before_image_rel_path,
      before_image_mime: representativeStep.before_image_mime,
      som_rel_path: representativeStep.som_rel_path,
      screenshot_context: representativeStep.screenshot_context ?? null,
      timing: representativeStep.timing ?? null,
      context_text: contextByStep.get(startStepSeq) || '',
      created_at_ms: representativeStep.created_at_ms ?? nowMs(),
    });
  };

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]!;
    const nextStep = steps[index + 1];
    bucket.push(step);

    if (shouldSplitSemanticChunk(bucket, nextStep)) {
      pushChunk(bucket);
      bucket = [];
    }
  }

  if (bucket.length) {
    pushChunk(bucket);
  }

  return chunkDocs;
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

  private getRunDir(sessionId: string, runId: string, runSeq?: number) {
    const sessionPart = safePathPart(sessionId || 'session');
    return path.join(
      this.dirs.rawDir,
      'sessions',
      sessionPart,
      'runs',
      runSeq != null ? getRunDirName(runId, { runId, runSeq }) : runId,
    );
  }

  private async materializeRecordsRun(run: RecordsKnowledgeBaseRun) {
    const runDir = this.getRunDir(run.sessionId, run.runId, run.runSeq);
    const runDirRel = toRelPath(this.dirs.rootDir, runDir);

    await fs.mkdir(runDir, { recursive: true });
    await Promise.all(
      [
        path.join(runDir, 'screenshots'),
        path.join(runDir, 'som'),
      ].map((dir) => fs.mkdir(dir, { recursive: true })),
    );

    await writeJson(path.join(runDir, 'run.json'), {
      schema_version: 1,
      session_id: run.sessionId,
      run_id: run.runId,
      run_seq: run.runSeq,
      source: run.source,
      source_key: run.sourceKey,
      instruction_text: run.instructionText,
      operator: run.operator,
      started_at_ms: run.startedAtMs,
      ended_at_ms: run.endedAtMs,
      status: toKBRunStatus(run.status),
      created_at_ms: run.startedAtMs,
      updated_at_ms: nowMs(),
    });

    const conversationDocs = run.conversations.map((conversation) => ({
        seq_in_run: conversation.seqInRun,
        role: conversation.role,
        value_text: conversation.valueIsImage
          ? '<image>'
          : conversation.valueText,
        value_is_image: conversation.valueIsImage,
        timing: conversation.timing,
        screenshot_context: conversation.screenshotContext,
        screenshot_mime: conversation.screenshotMime,
        screenshot_rel_path: conversation.screenshotRelPath
          ? toRecordsArtifactRef(conversation.screenshotRelPath)
          : null,
        som_rel_path: conversation.somRelPath
          ? toRecordsArtifactRef(conversation.somRelPath)
          : null,
        prediction_parsed: conversation.predictionParsed,
        created_at_ms: conversation.createdAtMs,
      })) satisfies KBConversationDoc[];

    await writeJsonl(path.join(runDir, 'conversations.jsonl'), conversationDocs);

    const stepDocs = run.steps.map((step) => ({
        doc_id: step.docId,
        doc_type: 'step',
        session_id: step.sessionId,
        run_id: step.runId,
        run_dir_rel: runDirRel,
        run_started_at_ms: step.runStartedAtMs,
        operator: step.operator,
        instruction_text: step.instructionText,
        step_seq: step.stepSeq,
        assistant_summary: step.assistantSummary,
        actions: step.actions,
        before_image_rel_path: step.beforeImageRelPath
          ? toRecordsArtifactRef(step.beforeImageRelPath)
          : null,
        before_image_mime: step.beforeImageMime,
        som_rel_path: step.somRelPath
          ? toRecordsArtifactRef(step.somRelPath)
          : null,
        screenshot_context: step.screenshotContext,
        timing: step.timing,
        created_at_ms: step.createdAtMs,
      })) satisfies KBStepDoc[];

    await writeJsonl(path.join(runDir, 'steps.jsonl'), stepDocs);
    await writeJsonl(
      path.join(runDir, 'chunks.jsonl'),
      buildChunkDocs({
        conversations: conversationDocs,
        steps: stepDocs,
      }),
    );

    return runDir;
  }

  private async syncRecordsRun(runId: string) {
    await recordsService.init();
    const run = await recordsService.getKnowledgeBaseRun(runId);
    if (!run) return null;
    return await this.materializeRecordsRun(run);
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
    sharedRun?: SharedRunRef;
  }) {
    await this.init();
    if (!this.initialized) return null;

    const startedAtMs = params.startedAtMs ?? nowMs();
    const sessionPart = safePathPart(params.sessionId || 'session');
    const runId = params.sharedRun?.runId || `${startedAtMs}-${crypto.randomUUID()}`;
    const runDir = path.join(
      this.dirs.rawDir,
      'sessions',
      sessionPart,
      'runs',
      getRunDirName(runId, params.sharedRun),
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
        run_seq: params.sharedRun?.runSeq ?? null,
        ended_at_ms: null,
        status: 'running',
        created_at_ms: nowMs(),
      });

      // Create files (append-only).
      const conversationsPath = path.join(runDir, 'conversations.jsonl');
      await fs.writeFile(conversationsPath, '', 'utf8');
      await fs.writeFile(path.join(runDir, 'steps.jsonl'), '', 'utf8');
      await fs.writeFile(path.join(runDir, 'chunks.jsonl'), '', 'utf8');
      await appendJsonl(conversationsPath, {
        seq_in_run: 1,
        role: 'human',
        value_text: params.instructionText,
        value_is_image: false,
        timing: {
          start: startedAtMs,
          end: startedAtMs,
          cost: 0,
        },
        screenshot_context: null,
        screenshot_mime: null,
        screenshot_rel_path: null,
        som_rel_path: null,
        prediction_parsed: null,
        created_at_ms: startedAtMs,
      });

      this.activeRun = {
        sessionId: params.sessionId,
        runId,
        runDir,
        startedAtMs,
        instructionText: params.instructionText,
        operator: params.operator,
        sharedRun: params.sharedRun,
        nextConversationSeq: 1,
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
        const artifactMime = screenshotMime || 'image/jpeg';

        let screenshotRelPath: string | null = null;
        if (valueIsImage && conv.screenshotBase64) {
          if (run.sharedRun) {
            const artifactId = deterministicUuid(
              `magent:artifact:${run.sharedRun.runId}:screenshot:${seq}`,
            );
            screenshotRelPath = toRecordsArtifactRef(
              buildArtifactRelPath({
                sessionId: run.sessionId,
                runSeq: run.sharedRun.runSeq,
                runId: run.sharedRun.runId,
                kind: 'screenshot',
                seqInRun: seq,
                artifactId,
                ext: getExtByMime(artifactMime),
              }),
            );
          } else {
            const ext = extFromMime(screenshotMime);
            const fileName = `${String(seq).padStart(6, '0')}.${ext}`;
            const absPath = path.join(run.runDir, 'screenshots', fileName);
            const buffer = Buffer.from(conv.screenshotBase64, 'base64');
            await fs.writeFile(absPath, Uint8Array.from(buffer));
            screenshotRelPath = toRelPath(rootDir, absPath);
          }

          run.lastScreenshot = {
            relPath: screenshotRelPath,
            mime: artifactMime,
            screenshotContext,
          };
        }

        let somRelPath: string | null = null;
        if (conv.screenshotBase64WithElementMarker) {
          if (run.sharedRun && !valueIsImage) {
            const artifactId = deterministicUuid(
              `magent:artifact:${run.sharedRun.runId}:som:${seq}`,
            );
            somRelPath = toRecordsArtifactRef(
              buildArtifactRelPath({
                sessionId: run.sessionId,
                runSeq: run.sharedRun.runSeq,
                runId: run.sharedRun.runId,
                kind: 'som',
                seqInRun: seq,
                artifactId,
                ext: getExtByMime(artifactMime),
              }),
            );
          } else {
            const ext = extFromMime(screenshotMime);
            const fileName = `${String(seq).padStart(6, '0')}.${ext}`;
            const absPath = path.join(run.runDir, 'som', fileName);
            const buffer = Buffer.from(conv.screenshotBase64WithElementMarker, 'base64');
            await fs.writeFile(absPath, Uint8Array.from(buffer));
            somRelPath = toRelPath(rootDir, absPath);
          }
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
            doc_type: 'step',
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

  private async materializeLocalRunChunks(runDir: string) {
    const conversations = await readJsonl<KBConversationDoc>(
      path.join(runDir, 'conversations.jsonl'),
    );
    const steps = await readJsonl<KBStepDoc>(path.join(runDir, 'steps.jsonl'));
    const normalizedSteps = steps.map((step) => ({
      ...step,
      doc_type: step.doc_type || 'step',
    }));

    await writeJsonl(
      path.join(runDir, 'chunks.jsonl'),
      buildChunkDocs({
        conversations,
        steps: normalizedSteps,
      }),
    );
  }

  private async collectRunDirs(rootDir: string): Promise<string[]> {
    const runDirs: string[] = [];

    const walk = async (dirPath: string): Promise<void> => {
      const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const absPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          await walk(absPath);
          continue;
        }
        if (entry.isFile() && entry.name === 'steps.jsonl') {
          runDirs.push(path.dirname(absPath));
        }
      }
    };

    await walk(rootDir);
    return runDirs;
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

    if (!run.sharedRun) {
      try {
        await this.materializeLocalRunChunks(run.runDir);
      } catch (error) {
        this.setLastError(error);
        logger.error('[KB] materialize local chunks failed', error);
      }
    }

    if (!env.kbAutoLearn) return;

    // Non-blocking ingestion (queued).
    this.enqueueIngest(async () => {
      try {
        const runDir = run.sharedRun
          ? ((await this.syncRecordsRun(run.runId)) ?? run.runDir)
          : run.runDir;
        const resp = await knowledgeBaseBridge.ingestRun(runDir);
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
    docTypes?: Array<'chunk' | 'step'>;
    fallbackToStep?: boolean;
  }) {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    const text = String(params.text || '').trim();
    if (!text && !params.imageDataUri) {
      return { results: [] as any[] };
    }

    const execSearch = async (docTypes?: Array<'chunk' | 'step'>) =>
      await knowledgeBaseBridge.search({
        text,
        image_data_uri: params.imageDataUri,
        top_k: params.topK,
        doc_types: docTypes,
      } as any);

    const requestedDocTypes = params.docTypes?.filter(Boolean);
    const primaryResponse = await execSearch(requestedDocTypes);
    if (
      !requestedDocTypes?.length ||
      (primaryResponse?.results || []).length > 0 ||
      !params.fallbackToStep ||
      requestedDocTypes.includes('step')
    ) {
      return primaryResponse;
    }

    return await execSearch(['step']);
  }

  public async rebuildIndex() {
    await this.init();
    if (!this.initialized) throw new Error(this.lastError || 'KB not initialized');
    await this.flushWrites();
    await recordsService.init();

    const recordsStatus = recordsService.getStatus();
    if (!recordsStatus.enabled) {
      const runDirs = await this.collectRunDirs(path.join(this.dirs.rawDir, 'sessions'));
      for (const runDir of runDirs) {
        // eslint-disable-next-line no-await-in-loop
        await this.materializeLocalRunChunks(runDir);
      }
      return await knowledgeBaseBridge.rebuild();
    }

    const runs = await recordsService.listKnowledgeBaseRuns();
    const runDirs: string[] = [];
    for (const run of runs) {
      // Keep the on-disk raw shape in sync with the DB-backed projection.
      // This lets Python index/search keep using the same lightweight file contract.
      // eslint-disable-next-line no-await-in-loop
      runDirs.push(await this.materializeRecordsRun(run));
    }

    await knowledgeBaseBridge.resetIndex();

    let ingested = 0;
    for (const runDir of runDirs) {
      // eslint-disable-next-line no-await-in-loop
      const resp = await knowledgeBaseBridge.ingestRun(runDir);
      ingested += Number(resp?.ingested || 0);
    }

    return {
      ok: true,
      source: 'records',
      runs: runDirs.length,
      ingested,
    };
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

    const rootInfo = relPath.startsWith(RECORDS_ARTIFACT_REF_PREFIX)
      ? {
          rootDir: resolveArtifactRoot().rootDir,
          relPath: relPath.slice(RECORDS_ARTIFACT_REF_PREFIX.length),
        }
      : {
          rootDir: this.dirs.rootDir,
          relPath,
        };

    const absPath = resolveArtifactRef(rootInfo.rootDir, rootInfo.relPath);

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
