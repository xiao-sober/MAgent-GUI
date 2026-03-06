/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import type { Pool, RowDataPacket } from 'mysql2/promise';

import { logger } from '@main/logger';
import { SettingStore } from '@main/store/setting';
import type { ConversationWithSoM } from '@main/shared/types';
import type { PredictionParsed, StatusEnum } from '@ui-tars/shared/types';

import { ensureRecordsSchema } from './mysqlSchema';
import { closeRecordsPool, getRecordsMysqlConfig, getRecordsPool } from './mysqlPool';
import {
  buildArtifactRelPath,
  ensureArtifactRootExists,
  getExtByMime,
  resolveArtifactRoot,
  toAbsoluteArtifactPath,
  type ArtifactKind,
} from './artifactStorage';
import { base64ToBuffer } from './imageCodec';
import { deterministicUuid, sha256 } from './ids';

type RecordsMysqlStatus = {
  configured: boolean;
  connected: boolean;
  host?: string;
  port?: number;
  database?: string;
};

export type RecordsSessionItem = {
  id: string;
  name: string;
  meta: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
};

export type RecordsKnowledgeBaseConversation = {
  seqInRun: number;
  role: 'human' | 'gpt';
  valueText: string;
  valueIsImage: boolean;
  timing: {
    start: number;
    end: number;
    cost: number;
  } | null;
  screenshotContext: Record<string, unknown> | null;
  screenshotMime: string | null;
  screenshotRelPath: string | null;
  somRelPath: string | null;
  predictionParsed: PredictionParsed[] | null;
  createdAtMs: number;
};

export type RecordsKnowledgeBaseStep = {
  docId: string;
  sessionId: string;
  runId: string;
  stepSeq: number;
  runStartedAtMs: number;
  operator: string;
  instructionText: string;
  assistantSummary: string;
  actions: PredictionParsed[];
  beforeImageRelPath: string | null;
  beforeImageMime: string | null;
  somRelPath: string | null;
  screenshotContext: Record<string, unknown> | null;
  timing: {
    start: number;
    end: number;
    cost: number;
  } | null;
  createdAtMs: number;
};

export type RecordsKnowledgeBaseRun = {
  sessionId: string;
  runId: string;
  runSeq: number;
  source: 'live' | 'idb';
  sourceKey: string;
  instructionText: string;
  operator: string;
  status: string;
  startedAtMs: number;
  endedAtMs: number | null;
  conversations: RecordsKnowledgeBaseConversation[];
  steps: RecordsKnowledgeBaseStep[];
};

export type RecordsKnowledgeBaseRunReplay = Omit<
  RecordsKnowledgeBaseRun,
  'conversations'
> & {
  conversations: ConversationWithSoM[];
};

export type RecordsStatus = {
  enabled: boolean;
  schemaReady: boolean;
  artifactRoot?: string;
  mysql: RecordsMysqlStatus;
  pendingWrites: number;
  lastError?: string;
  activeRun?: {
    sessionId: string;
    runId: string;
    runSeq: number;
    source: string;
    sourceKey: string;
    nextSeqInRun: number;
  };
};

type UpsertSessionInput = {
  sessionId: string;
  name: string;
  operator: string;
  metaJson?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
};

type RunIdentity = {
  sessionId: string;
  source: 'live' | 'idb';
  sourceKey: string;
};

type CreateOrGetRunInput = RunIdentity & {
  instructionText: string;
  operator: string;
  startedAtMs: number;
  settingsSnapshotJson?: unknown;
};

type RunRef = RunIdentity & {
  runId: string;
  runSeq: number;
};

type ActiveRunContext = RunRef & {
  nextSeqInRun: number;
  startedAtMs: number;
};

function toJson(value: unknown): string | null {
  if (value === undefined) return null;
  return JSON.stringify(value);
}

function clampInt(value: number | null | undefined): number | null {
  if (value == null) return null;
  if (!Number.isFinite(value)) return null;
  return Math.trunc(value);
}

function clampVarchar(value: string, maxChars: number): string {
  const chars = Array.from(value);
  if (chars.length <= maxChars) return value;
  return chars.slice(0, maxChars).join('');
}

function clampVarcharNullable(
  value: string | null | undefined,
  maxChars: number,
): string | null {
  if (value == null) return null;
  return clampVarchar(value, maxChars);
}

function parseJsonValue<T>(value: unknown): T | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  if (typeof value === 'object') {
    return value as T;
  }
  return null;
}

function safePathPart(input: string): string {
  return input.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 128);
}

function sanitizeRawConversation(conv: ConversationWithSoM): unknown {
  // Avoid storing huge base64 fields in MySQL.
  const {
    screenshotBase64,
    screenshotBase64WithElementMarker,
    ...rest
  } = conv as any;
  return rest;
}

function sanitizeSettingsSnapshot(snapshot: unknown): unknown {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;

  const cloned = { ...(snapshot as Record<string, unknown>) };
  // Avoid persisting secrets.
  delete (cloned as any).vlmApiKey;
  return cloned;
}

export class RecordsService {
  private static instance: RecordsService;

  private pool: Pool | null = null;
  private schemaReady = false;
  private artifactRoot: string | null = null;
  private lastError: string | null = null;

  private activeRun: ActiveRunContext | null = null;

  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;

  private constructor() {}

  public static getInstance(): RecordsService {
    if (!RecordsService.instance) {
      RecordsService.instance = new RecordsService();
    }
    return RecordsService.instance;
  }

  public async init(): Promise<void> {
    if (this.schemaReady) return;

    const mysqlConfig = getRecordsMysqlConfig();
    this.pool = await getRecordsPool();
    if (!this.pool) {
      this.schemaReady = false;
      this.lastError = mysqlConfig ? 'MySQL connection failed' : null;
      return;
    }

    try {
      await ensureRecordsSchema(this.pool);
      this.schemaReady = true;
    } catch (error) {
      this.schemaReady = false;
      this.lastError = error instanceof Error ? error.message : String(error);
      logger.error('[records][schema] init failed:', error);
      return;
    }

    const { rootDir } = resolveArtifactRoot();
    try {
      await ensureArtifactRootExists(rootDir);
      this.artifactRoot = rootDir;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      logger.error('[records][artifact] init failed:', error);
    }
  }

  public async dispose(): Promise<void> {
    this.activeRun = null;
    await this.flush();
    await closeRecordsPool().catch(() => {});
    this.pool = null;
    this.schemaReady = false;
  }

  public getStatus(): RecordsStatus {
    const mysqlConfig = getRecordsMysqlConfig();
    return {
      enabled: !!(this.pool && this.schemaReady && this.artifactRoot),
      schemaReady: this.schemaReady,
      artifactRoot: this.artifactRoot || undefined,
      mysql: {
        configured: !!mysqlConfig,
        connected: !!this.pool,
        host: mysqlConfig?.host,
        port: mysqlConfig?.port,
        database: mysqlConfig?.database,
      },
      pendingWrites: this.pendingWrites,
      lastError: this.lastError || undefined,
      activeRun: this.activeRun
        ? {
            sessionId: this.activeRun.sessionId,
            runId: this.activeRun.runId,
            runSeq: this.activeRun.runSeq,
            source: this.activeRun.source,
            sourceKey: this.activeRun.sourceKey,
            nextSeqInRun: this.activeRun.nextSeqInRun,
          }
        : undefined,
    };
  }

  private setLastError(error: unknown) {
    this.lastError = error instanceof Error ? error.message : String(error);
  }

  private enqueue(write: () => Promise<void>) {
    this.pendingWrites += 1;
    this.writeChain = this.writeChain
      .then(async () => {
        await write();
        this.lastError = null;
      })
      .catch((error) => {
        this.setLastError(error);
        logger.error('[records] write failed:', error);
      })
      .finally(() => {
        this.pendingWrites -= 1;
      });
  }

  public async flush() {
    await this.writeChain;
  }

  private get isEnabled() {
    return !!(this.pool && this.schemaReady && this.artifactRoot);
  }

  private async upsertSession(input: UpsertSessionInput) {
    if (!this.pool) throw new Error('records mysql pool not ready');

    const now = Date.now();
    const createdAtMs = input.createdAtMs ?? now;
    const updatedAtMs = input.updatedAtMs ?? now;

    await this.pool.query(
      `
      INSERT INTO magent_session
        (session_id, name, operator, meta_json, created_at_ms, updated_at_ms)
      VALUES
        (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        operator = VALUES(operator),
        meta_json = COALESCE(VALUES(meta_json), meta_json),
        created_at_ms = LEAST(created_at_ms, VALUES(created_at_ms)),
        updated_at_ms = GREATEST(updated_at_ms, VALUES(updated_at_ms));
      `,
      [
        input.sessionId,
        input.name,
        clampVarchar(input.operator, 64),
        toJson(input.metaJson),
        createdAtMs,
        updatedAtMs,
      ],
    );
  }

  private mapSessionRow(
    row:
      | {
          session_id?: string;
          name?: string;
          meta_json?: unknown;
          created_at_ms?: number;
          updated_at_ms?: number;
        }
      | undefined,
  ): RecordsSessionItem | null {
    if (!row?.session_id) return null;

    return {
      id: row.session_id,
      name: String(row.name ?? ''),
      meta:
        parseJsonValue<Record<string, unknown>>(row.meta_json) ||
        Object.create(null),
      createdAt: Number(row.created_at_ms ?? Date.now()),
      updatedAt: Number(row.updated_at_ms ?? Date.now()),
    };
  }

  private async getSessionById(sessionId: string): Promise<RecordsSessionItem | null> {
    if (!this.pool) throw new Error('records mysql pool not ready');

    const [rows] = await this.pool.query<RowDataPacket[]>(
      `
      SELECT session_id, name, meta_json, created_at_ms, updated_at_ms
      FROM magent_session
      WHERE session_id = ?
      LIMIT 1
      `,
      [sessionId],
    );

    return this.mapSessionRow(rows?.[0] as any);
  }

  private async readArtifactBase64(relPath: string): Promise<string | null> {
    if (!this.artifactRoot) return null;

    const absPath = toAbsoluteArtifactPath(this.artifactRoot, relPath);
    try {
      const buffer = await fs.readFile(absPath);
      return buffer.toString('base64');
    } catch (error) {
      logger.warn('[records] readArtifactBase64 failed', {
        relPath,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  private async getRunByIdentity(
    identity: RunIdentity,
  ): Promise<RunRef | null> {
    if (!this.pool) throw new Error('records mysql pool not ready');

    const [rows] = await this.pool.query<RowDataPacket[]>(
      `
      SELECT run_id, run_seq
      FROM magent_run
      WHERE session_id = ? AND source = ? AND source_key = ?
      LIMIT 1
      `,
      [identity.sessionId, identity.source, identity.sourceKey],
    );

    const row = rows?.[0] as { run_id?: string; run_seq?: number } | undefined;
    if (!row?.run_id || row.run_seq == null) return null;

    return {
      ...identity,
      runId: row.run_id,
      runSeq: Number(row.run_seq),
    };
  }

  private async createOrGetRun(input: CreateOrGetRunInput): Promise<RunRef> {
    if (!this.pool) throw new Error('records mysql pool not ready');

    const existing = await this.getRunByIdentity(input);
    if (existing) return existing;

    const runId = deterministicUuid(
      `magent:run:${input.sessionId}:${input.source}:${input.sourceKey}`,
    );

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();

      await connection.query(
        'SELECT session_id FROM magent_session WHERE session_id = ? FOR UPDATE',
        [input.sessionId],
      );

      const [seqRows] = await connection.query<RowDataPacket[]>(
        'SELECT COALESCE(MAX(run_seq), 0) + 1 AS nextSeq FROM magent_run WHERE session_id = ?',
        [input.sessionId],
      );
      const runSeq = Number((seqRows?.[0] as any)?.nextSeq || 1);

      await connection.query(
        `
        INSERT INTO magent_run
          (run_id, session_id, run_seq, source, source_key,
           instruction_text, operator,
           rest_user_data_json, settings_snapshot_json,
           status, error_json,
           started_at_ms, ended_at_ms)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          runId,
          input.sessionId,
          runSeq,
          input.source,
          input.sourceKey,
          input.instructionText,
          clampVarchar(input.operator, 64),
          null,
          toJson(input.settingsSnapshotJson),
          'running',
          null,
          input.startedAtMs,
          null,
        ],
      );

      await connection.commit();

      return {
        sessionId: input.sessionId,
        source: input.source,
        sourceKey: input.sourceKey,
        runId,
        runSeq,
      };
    } catch (error) {
      await connection.rollback().catch(() => {});

      // If a parallel insert won, fetch and return.
      const fetched = await this.getRunByIdentity(input);
      if (fetched) return fetched;

      throw error;
    } finally {
      connection.release();
    }
  }

  private async upsertMessage(params: {
    runId: string;
    seqInRun: number;
    role: 'human' | 'gpt';
    valueText: string;
    valueIsImage: boolean;
    timingStartMs: number | null;
    timingEndMs: number | null;
    timingCostMs: number | null;
    screenshotContextJson: unknown;
    screenshotArtifactId: string | null;
    somArtifactId: string | null;
    rawJson: unknown;
    createdAtMs: number;
  }): Promise<number> {
    if (!this.pool) throw new Error('records mysql pool not ready');

    const [result] = await this.pool.query<any>(
      `
      INSERT INTO magent_message
        (run_id, seq_in_run, role, value_text, value_is_image,
         timing_start_ms, timing_end_ms, timing_cost_ms,
         screenshot_context_json,
         screenshot_artifact_id, som_artifact_id,
         raw_json,
         created_at_ms)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        role = VALUES(role),
        value_text = VALUES(value_text),
        value_is_image = VALUES(value_is_image),
        timing_start_ms = VALUES(timing_start_ms),
        timing_end_ms = VALUES(timing_end_ms),
        timing_cost_ms = VALUES(timing_cost_ms),
        screenshot_context_json = COALESCE(VALUES(screenshot_context_json), screenshot_context_json),
        screenshot_artifact_id = COALESCE(VALUES(screenshot_artifact_id), screenshot_artifact_id),
        som_artifact_id = COALESCE(VALUES(som_artifact_id), som_artifact_id),
        raw_json = COALESCE(VALUES(raw_json), raw_json),
        message_id = LAST_INSERT_ID(message_id);
      `,
      [
        params.runId,
        params.seqInRun,
        params.role,
        params.valueText,
        params.valueIsImage ? 1 : 0,
        params.timingStartMs,
        params.timingEndMs,
        params.timingCostMs,
        toJson(params.screenshotContextJson),
        params.screenshotArtifactId,
        params.somArtifactId,
        toJson(params.rawJson),
        params.createdAtMs,
      ],
    );

    return Number(result?.insertId || 0);
  }

  private async upsertArtifact(params: {
    artifactId: string;
    runId: string;
    seqInRun: number;
    kind: ArtifactKind;
    mime: string;
    relPath: string;
    sizeBytes: number;
    sha256: Buffer | null;
    width: number | null;
    height: number | null;
    scaleFactor: number | null;
    createdAtMs: number;
  }) {
    if (!this.pool) throw new Error('records mysql pool not ready');

    await this.pool.query(
      `
      INSERT INTO magent_artifact
        (artifact_id, run_id, seq_in_run, kind, mime, rel_path,
         size_bytes, sha256, width, height, scale_factor, created_at_ms)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        mime = VALUES(mime),
        rel_path = VALUES(rel_path),
        size_bytes = VALUES(size_bytes),
        sha256 = COALESCE(VALUES(sha256), sha256),
        width = COALESCE(VALUES(width), width),
        height = COALESCE(VALUES(height), height),
        scale_factor = COALESCE(VALUES(scale_factor), scale_factor);
      `,
      [
        params.artifactId,
        params.runId,
        params.seqInRun,
        params.kind,
        clampVarchar(params.mime, 64),
        params.relPath,
        params.sizeBytes,
        params.sha256,
        params.width,
        params.height,
        params.scaleFactor,
        params.createdAtMs,
      ],
    );
  }

  private async upsertActions(messageId: number, parsed: PredictionParsed[]) {
    if (!this.pool) throw new Error('records mysql pool not ready');
    const now = Date.now();

    for (let stepIndex = 0; stepIndex < parsed.length; stepIndex += 1) {
      const item = parsed[stepIndex]!;
      const actionInputs: any = item.action_inputs || {};
      const actionType =
        typeof item.action_type === 'string'
          ? item.action_type
          : String(item.action_type ?? '');
      const directionRaw =
        typeof actionInputs?.direction === 'string' ? actionInputs.direction : null;

      await this.pool.query(
        `
        INSERT INTO magent_action
          (message_id, step_index, action_type, thought, reflection,
           action_inputs_json,
           content_text, start_box, end_box, key_str, direction,
           created_at_ms)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          action_type = VALUES(action_type),
          thought = VALUES(thought),
          reflection = VALUES(reflection),
          action_inputs_json = COALESCE(VALUES(action_inputs_json), action_inputs_json),
          content_text = VALUES(content_text),
          start_box = VALUES(start_box),
          end_box = VALUES(end_box),
          key_str = VALUES(key_str),
          direction = VALUES(direction);
        `,
        [
          messageId,
          stepIndex,
          clampVarchar(actionType, 64),
          item.thought || null,
          item.reflection || null,
          toJson(actionInputs),
          actionInputs?.content ?? null,
          actionInputs?.start_box ?? null,
          actionInputs?.end_box ?? null,
          actionInputs?.key ?? actionInputs?.hotkey ?? null,
          clampVarcharNullable(directionRaw, 64),
          now,
        ],
      );
    }
  }

  private async writeArtifactFile(params: {
    relPath: string;
    buffer: Buffer;
  }): Promise<{ absPath: string; existed: boolean }> {
    if (!this.artifactRoot) throw new Error('artifact root not ready');

    const absPath = toAbsoluteArtifactPath(this.artifactRoot, params.relPath);
    const dir = path.dirname(absPath);

    try {
      await fs.access(absPath);
      return { absPath, existed: true };
    } catch {
      // continue to write
    }

    await fs.mkdir(dir, { recursive: true });

    const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmpPath, params.buffer as unknown as Uint8Array);
    try {
      await fs.rename(tmpPath, absPath);
      return { absPath, existed: false };
    } catch (error) {
      await fs.unlink(tmpPath).catch(() => {});

      try {
        await fs.access(absPath);
        return { absPath, existed: true };
      } catch {
        throw error;
      }
    }
  }

  private async saveArtifact(params: {
    sessionId: string;
    runId: string;
    runSeq: number;
    kind: ArtifactKind;
    seqInRun: number;
    mime: string;
    base64: string;
    width: number | null;
    height: number | null;
    scaleFactor: number | null;
    createdAtMs: number;
  }): Promise<{ artifactId: string; relPath: string }> {
    const mime = clampVarchar(params.mime, 64);
    const ext = getExtByMime(mime);
    const artifactId = deterministicUuid(
      `magent:artifact:${params.runId}:${params.kind}:${params.seqInRun}`,
    );

    const relPath = buildArtifactRelPath({
      sessionId: params.sessionId,
      runSeq: params.runSeq,
      runId: params.runId,
      kind: params.kind,
      seqInRun: params.seqInRun,
      artifactId,
      ext,
    });

    const buffer = base64ToBuffer(params.base64);
    const fileHash = sha256(buffer);

    await this.writeArtifactFile({ relPath, buffer });

    await this.upsertArtifact({
      artifactId,
      runId: params.runId,
      seqInRun: params.seqInRun,
      kind: params.kind,
      mime,
      relPath,
      sizeBytes: buffer.byteLength,
      sha256: fileHash,
      width: params.width,
      height: params.height,
      scaleFactor: params.scaleFactor,
      createdAtMs: params.createdAtMs,
    });

    return { artifactId, relPath };
  }

  public async beginLiveRun(params: {
    sessionId: string;
    sessionName: string;
    sessionOperator: string;
    instructionText: string;
    instructionTimingStartMs?: number;
  }): Promise<RunRef | null> {
    if (!this.isEnabled) return null;

    const startedAtMs = params.instructionTimingStartMs ?? Date.now();
    const source: RunIdentity['source'] = 'live';
    const sourceKey = String(startedAtMs);

    try {
      await this.upsertSession({
        sessionId: params.sessionId,
        name: params.sessionName,
        operator: params.sessionOperator,
        updatedAtMs: startedAtMs,
      });

      const runRef = await this.createOrGetRun({
        sessionId: params.sessionId,
        source,
        sourceKey,
        instructionText: params.instructionText,
        operator: params.sessionOperator,
        startedAtMs,
        settingsSnapshotJson: sanitizeSettingsSnapshot(SettingStore.getStore()),
      });

      this.activeRun = {
        ...runRef,
        nextSeqInRun: 0,
        startedAtMs,
      };

      // Persist the instruction as the first message in this run.
      await this.appendConversation({
        from: 'human',
        value: params.instructionText,
        timing: { start: startedAtMs, end: startedAtMs, cost: 0 },
      } as ConversationWithSoM);

      return runRef;
    } catch (error) {
      this.setLastError(error);
      logger.error('[records] beginLiveRun failed:', error);
      this.activeRun = null;
      return null;
    }
  }

  private async updateRunById(params: {
    runId: string;
    status: StatusEnum;
    endedAtMs: number;
    restUserData?: unknown;
    errorJson?: unknown;
  }) {
    if (!this.pool) throw new Error('records mysql pool not ready');

    await this.pool.query(
      `
      UPDATE magent_run
      SET status = ?,
          ended_at_ms = ?,
          rest_user_data_json = COALESCE(?, rest_user_data_json),
          error_json = COALESCE(?, error_json)
      WHERE run_id = ?
      `,
      [
        clampVarchar(params.status, 32),
        params.endedAtMs,
        toJson(params.restUserData),
        toJson(params.errorJson),
        params.runId,
      ],
    );
  }

  public async endActiveRun(params: {
    status: StatusEnum;
    restUserData?: unknown;
    errorJson?: unknown;
    endedAtMs?: number;
  }) {
    if (!this.isEnabled) return;
    if (!this.activeRun) return;

    const run = this.activeRun;
    const endedAtMs = params.endedAtMs ?? Date.now();

    await this.flush();

    try {
      await this.updateRunById({
        runId: run.runId,
        status: params.status,
        endedAtMs,
        restUserData: params.restUserData,
        errorJson: params.errorJson,
      });
    } catch (error) {
      this.setLastError(error);
      logger.error('[records] endActiveRun failed:', error);
    } finally {
      this.activeRun = null;
    }
  }

  private async persistConversationToRun(params: {
    sessionId: string;
    runId: string;
    runSeq: number;
    seqInRun: number;
    conv: ConversationWithSoM;
  }) {
    const { conv } = params;

    const timingStartMs = clampInt(conv.timing?.start);
    const timingEndMs = clampInt(conv.timing?.end);
    const timingCostMs = clampInt(conv.timing?.cost);

    const screenshotContext = conv.screenshotContext || null;

    const role = conv.from === 'human' ? 'human' : 'gpt';
    const valueText = conv.value ?? '';
    const valueIsImage = valueText === '<image>';

    let screenshotArtifactId: string | null = null;
    let somArtifactId: string | null = null;

    const width =
      (screenshotContext as any)?.size?.width != null
        ? Number((screenshotContext as any).size.width)
        : null;
    const height =
      (screenshotContext as any)?.size?.height != null
        ? Number((screenshotContext as any).size.height)
        : null;
    const scaleFactor =
      (screenshotContext as any)?.scaleFactor != null
        ? Number((screenshotContext as any).scaleFactor)
        : null;

    if (valueIsImage && conv.screenshotBase64) {
      const mime = (screenshotContext as any)?.mime || 'image/jpeg';
      const saved = await this.saveArtifact({
        sessionId: params.sessionId,
        runId: params.runId,
        runSeq: params.runSeq,
        kind: 'screenshot',
        seqInRun: params.seqInRun,
        mime,
        base64: conv.screenshotBase64,
        width,
        height,
        scaleFactor,
        createdAtMs: timingEndMs ?? Date.now(),
      });
      screenshotArtifactId = saved.artifactId;
    }

    if (!valueIsImage && (conv as any).screenshotBase64WithElementMarker) {
      const somBase64 = (conv as any).screenshotBase64WithElementMarker as
        | string
        | undefined;
      if (somBase64 && somBase64.trim()) {
        const mime = (screenshotContext as any)?.mime || 'image/jpeg';
        const saved = await this.saveArtifact({
          sessionId: params.sessionId,
          runId: params.runId,
          runSeq: params.runSeq,
          kind: 'som',
          seqInRun: params.seqInRun,
          mime,
          base64: somBase64,
          width,
          height,
          scaleFactor,
          createdAtMs: timingEndMs ?? Date.now(),
        });
        somArtifactId = saved.artifactId;
      }
    }

    const messageId = await this.upsertMessage({
      runId: params.runId,
      seqInRun: params.seqInRun,
      role,
      valueText,
      valueIsImage,
      timingStartMs,
      timingEndMs,
      timingCostMs,
      screenshotContextJson: screenshotContext,
      screenshotArtifactId,
      somArtifactId,
      rawJson: sanitizeRawConversation(conv),
      createdAtMs: timingEndMs ?? Date.now(),
    });

    if (role === 'gpt' && Array.isArray(conv.predictionParsed)) {
      await this.upsertActions(messageId, conv.predictionParsed);
    }
  }

  public async appendConversation(conv: ConversationWithSoM) {
    if (!this.isEnabled) return;
    if (!this.activeRun) return;

    const run = this.activeRun;
    run.nextSeqInRun += 1;
    const seqInRun = run.nextSeqInRun;

    this.enqueue(async () => {
      await this.persistConversationToRun({
        sessionId: run.sessionId,
        runId: run.runId,
        runSeq: run.runSeq,
        seqInRun,
        conv,
      });
    });
  }

  public async listSessions(): Promise<RecordsSessionItem[]> {
    if (!this.isEnabled) return [];
    if (!this.pool) throw new Error('records mysql pool not ready');

    const [rows] = await this.pool.query<RowDataPacket[]>(
      `
      SELECT session_id, name, meta_json, created_at_ms, updated_at_ms
      FROM magent_session
      ORDER BY updated_at_ms DESC, created_at_ms DESC
      `,
    );

    return (rows || [])
      .map((row) => this.mapSessionRow(row as any))
      .filter((row): row is RecordsSessionItem => !!row);
  }

  public async getSession(sessionId: string): Promise<RecordsSessionItem | null> {
    if (!this.isEnabled) return null;
    return await this.getSessionById(sessionId);
  }

  public async upsertSessionRecord(input: UpsertSessionInput) {
    if (!this.isEnabled) return null;

    await this.upsertSession(input);
    return await this.getSessionById(input.sessionId);
  }

  public async clearSessionRuns(sessionId: string): Promise<boolean> {
    if (!this.isEnabled) return false;
    if (!this.pool) throw new Error('records mysql pool not ready');

    const session = await this.getSessionById(sessionId);
    if (!session) return false;

    await this.flush();

    await this.pool.query('DELETE FROM magent_run WHERE session_id = ?', [sessionId]);
    await this.pool.query(
      'UPDATE magent_session SET updated_at_ms = ? WHERE session_id = ?',
      [Date.now(), sessionId],
    );

    if (this.artifactRoot) {
      const sessionDir = path.join(
        this.artifactRoot,
        'sessions',
        safePathPart(sessionId),
      );
      await fs.rm(sessionDir, { recursive: true, force: true }).catch((error) => {
        logger.warn('[records] clearSessionRuns cleanup failed', {
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    return true;
  }

  public async deleteSessionRecord(sessionId: string): Promise<boolean> {
    if (!this.isEnabled) return false;
    if (!this.pool) throw new Error('records mysql pool not ready');

    const session = await this.getSessionById(sessionId);
    if (!session) return false;

    await this.flush();

    const [result] = await this.pool.query<any>(
      'DELETE FROM magent_session WHERE session_id = ?',
      [sessionId],
    );

    if (this.artifactRoot) {
      const sessionDir = path.join(
        this.artifactRoot,
        'sessions',
        safePathPart(sessionId),
      );
      await fs.rm(sessionDir, { recursive: true, force: true }).catch((error) => {
        logger.warn('[records] deleteSessionRecord cleanup failed', {
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    return Number(result?.affectedRows || 0) > 0;
  }

  public async getSessionMessages(
    sessionId: string,
  ): Promise<ConversationWithSoM[] | null> {
    if (!this.isEnabled) return null;
    if (!this.pool) throw new Error('records mysql pool not ready');

    const session = await this.getSessionById(sessionId);
    if (!session) return null;

    type MessageRow = RowDataPacket & {
      message_id: number;
      seq_in_run: number;
      role: 'human' | 'gpt';
      value_text: string;
      timing_start_ms: number | null;
      timing_end_ms: number | null;
      timing_cost_ms: number | null;
      screenshot_context_json: unknown;
      raw_json: unknown;
      screenshot_rel_path: string | null;
      screenshot_mime: string | null;
      screenshot_width: number | null;
      screenshot_height: number | null;
      screenshot_scale_factor: number | null;
      som_rel_path: string | null;
      som_mime: string | null;
    };

    type ActionRow = RowDataPacket & {
      message_id: number;
      step_index: number;
      action_type: string;
      thought: string | null;
      reflection: string | null;
      action_inputs_json: unknown;
      content_text: string | null;
      start_box: string | null;
      end_box: string | null;
      key_str: string | null;
      direction: string | null;
    };

    const [[messageRows], [actionRows]] = await Promise.all([
      this.pool.query<MessageRow[]>(
        `
        SELECT
          m.message_id,
          m.seq_in_run,
          m.role,
          m.value_text,
          m.timing_start_ms,
          m.timing_end_ms,
          m.timing_cost_ms,
          m.screenshot_context_json,
          m.raw_json,
          screenshot.rel_path AS screenshot_rel_path,
          screenshot.mime AS screenshot_mime,
          screenshot.width AS screenshot_width,
          screenshot.height AS screenshot_height,
          screenshot.scale_factor AS screenshot_scale_factor,
          som.rel_path AS som_rel_path,
          som.mime AS som_mime
        FROM magent_message m
        INNER JOIN magent_run r ON r.run_id = m.run_id
        LEFT JOIN magent_artifact screenshot
          ON screenshot.artifact_id = m.screenshot_artifact_id
        LEFT JOIN magent_artifact som
          ON som.artifact_id = m.som_artifact_id
        WHERE r.session_id = ?
        ORDER BY r.run_seq ASC, m.seq_in_run ASC
        `,
        [sessionId],
      ),
      this.pool.query<ActionRow[]>(
        `
        SELECT
          a.message_id,
          a.step_index,
          a.action_type,
          a.thought,
          a.reflection,
          a.action_inputs_json,
          a.content_text,
          a.start_box,
          a.end_box,
          a.key_str,
          a.direction
        FROM magent_action a
        INNER JOIN magent_message m ON m.message_id = a.message_id
        INNER JOIN magent_run r ON r.run_id = m.run_id
        WHERE r.session_id = ?
        ORDER BY m.run_id ASC, m.seq_in_run ASC, a.step_index ASC
        `,
        [sessionId],
      ),
    ]);

    if (!messageRows?.length) {
      return [];
    }

    const actionsByMessageId = new Map<number, PredictionParsed[]>();
    for (const row of actionRows || []) {
      const actionInputs =
        parseJsonValue<Record<string, unknown>>(row.action_inputs_json) || {};

      if (actionInputs.content == null && row.content_text != null) {
        actionInputs.content = row.content_text;
      }
      if (actionInputs.start_box == null && row.start_box != null) {
        actionInputs.start_box = row.start_box;
      }
      if (actionInputs.end_box == null && row.end_box != null) {
        actionInputs.end_box = row.end_box;
      }
      if (actionInputs.key == null && row.key_str != null) {
        actionInputs.key = row.key_str;
      }
      if (actionInputs.direction == null && row.direction != null) {
        actionInputs.direction = row.direction;
      }

      const current = actionsByMessageId.get(Number(row.message_id)) || [];
      current.push({
        action_type: String(row.action_type || ''),
        thought: row.thought || '',
        reflection: row.reflection || null,
        action_inputs: actionInputs,
      });
      actionsByMessageId.set(Number(row.message_id), current);
    }

    const artifactCache = new Map<string, Promise<string | null>>();
    const getArtifact = (relPath: string | null | undefined) => {
      if (!relPath) return Promise.resolve(null);
      const cached = artifactCache.get(relPath);
      if (cached) return cached;

      const pending = this.readArtifactBase64(relPath);
      artifactCache.set(relPath, pending);
      return pending;
    };

    return await Promise.all(
      (messageRows || []).map(async (row) => {
        const rawConversation =
          parseJsonValue<Record<string, unknown>>(row.raw_json) || {};
        const screenshotContext =
          parseJsonValue<Record<string, unknown>>(row.screenshot_context_json) ||
          parseJsonValue<Record<string, unknown>>(rawConversation.screenshotContext) ||
          null;

        if (screenshotContext && typeof screenshotContext === 'object') {
          if (!screenshotContext.mime) {
            screenshotContext.mime = row.screenshot_mime || row.som_mime || 'image/jpeg';
          }
          if (
            !screenshotContext.size &&
            row.screenshot_width != null &&
            row.screenshot_height != null
          ) {
            screenshotContext.size = {
              width: Number(row.screenshot_width),
              height: Number(row.screenshot_height),
            };
          }
          if (
            screenshotContext.scaleFactor == null &&
            row.screenshot_scale_factor != null
          ) {
            screenshotContext.scaleFactor = Number(row.screenshot_scale_factor);
          }
        }

        const predictionParsed =
          actionsByMessageId.get(Number(row.message_id)) ||
          (Array.isArray(rawConversation.predictionParsed)
            ? (rawConversation.predictionParsed as PredictionParsed[])
            : undefined);

        const timingStart =
          row.timing_start_ms != null ? Number(row.timing_start_ms) : undefined;
        const timingEnd =
          row.timing_end_ms != null ? Number(row.timing_end_ms) : undefined;
        const timingCost =
          row.timing_cost_ms != null
            ? Number(row.timing_cost_ms)
            : timingStart != null && timingEnd != null
              ? timingEnd - timingStart
              : undefined;

        const screenshotBase64 = await getArtifact(row.screenshot_rel_path);
        const screenshotBase64WithElementMarker = await getArtifact(
          row.som_rel_path,
        );

        return {
          from: row.role === 'human' ? 'human' : 'gpt',
          value: String(row.value_text ?? ''),
          timing:
            timingStart != null || timingEnd != null || timingCost != null
              ? {
                  start: timingStart ?? timingEnd ?? Date.now(),
                  end: timingEnd ?? timingStart ?? Date.now(),
                  cost: timingCost ?? 0,
                }
              : undefined,
          screenshotBase64: screenshotBase64 || undefined,
          screenshotContext:
            screenshotContext && Object.keys(screenshotContext).length > 0
              ? (screenshotContext as ConversationWithSoM['screenshotContext'])
              : undefined,
          predictionParsed,
          screenshotBase64WithElementMarker:
            screenshotBase64WithElementMarker || undefined,
        } satisfies ConversationWithSoM;
      }),
    );
  }

  private async queryKnowledgeBaseRuns(
    runId?: string,
  ): Promise<RecordsKnowledgeBaseRun[]> {
    if (!this.isEnabled) return [];
    if (!this.pool) throw new Error('records mysql pool not ready');

    await this.flush();

    type RunRow = RowDataPacket & {
      run_id: string;
      session_id: string;
      run_seq: number;
      source: 'live' | 'idb';
      source_key: string;
      instruction_text: string;
      operator: string;
      status: string;
      started_at_ms: number;
      ended_at_ms: number | null;
    };

    type MessageRow = RowDataPacket & {
      run_id: string;
      message_id: number;
      seq_in_run: number;
      role: 'human' | 'gpt';
      value_text: string;
      value_is_image: number | boolean;
      timing_start_ms: number | null;
      timing_end_ms: number | null;
      timing_cost_ms: number | null;
      screenshot_context_json: unknown;
      raw_json: unknown;
      created_at_ms: number;
      screenshot_rel_path: string | null;
      screenshot_mime: string | null;
      screenshot_width: number | null;
      screenshot_height: number | null;
      screenshot_scale_factor: number | null;
      som_rel_path: string | null;
      som_mime: string | null;
    };

    type ActionRow = RowDataPacket & {
      message_id: number;
      step_index: number;
      action_type: string;
      thought: string | null;
      reflection: string | null;
      action_inputs_json: unknown;
      content_text: string | null;
      start_box: string | null;
      end_box: string | null;
      key_str: string | null;
      direction: string | null;
    };

    const whereSql = runId ? 'WHERE r.run_id = ?' : '';
    const whereParams = runId ? [runId] : [];

    const [[runRows], [messageRows], [actionRows]] = await Promise.all([
      this.pool.query<RunRow[]>(
        `
        SELECT
          r.run_id,
          r.session_id,
          r.run_seq,
          r.source,
          r.source_key,
          r.instruction_text,
          r.operator,
          r.status,
          r.started_at_ms,
          r.ended_at_ms
        FROM magent_run r
        ${whereSql}
        ORDER BY r.session_id ASC, r.run_seq ASC
        `,
        whereParams,
      ),
      this.pool.query<MessageRow[]>(
        `
        SELECT
          r.run_id,
          m.message_id,
          m.seq_in_run,
          m.role,
          m.value_text,
          m.value_is_image,
          m.timing_start_ms,
          m.timing_end_ms,
          m.timing_cost_ms,
          m.screenshot_context_json,
          m.raw_json,
          m.created_at_ms,
          screenshot.rel_path AS screenshot_rel_path,
          screenshot.mime AS screenshot_mime,
          screenshot.width AS screenshot_width,
          screenshot.height AS screenshot_height,
          screenshot.scale_factor AS screenshot_scale_factor,
          som.rel_path AS som_rel_path,
          som.mime AS som_mime
        FROM magent_message m
        INNER JOIN magent_run r ON r.run_id = m.run_id
        LEFT JOIN magent_artifact screenshot
          ON screenshot.artifact_id = m.screenshot_artifact_id
        LEFT JOIN magent_artifact som
          ON som.artifact_id = m.som_artifact_id
        ${whereSql}
        ORDER BY r.session_id ASC, r.run_seq ASC, m.seq_in_run ASC
        `,
        whereParams,
      ),
      this.pool.query<ActionRow[]>(
        `
        SELECT
          a.message_id,
          a.step_index,
          a.action_type,
          a.thought,
          a.reflection,
          a.action_inputs_json,
          a.content_text,
          a.start_box,
          a.end_box,
          a.key_str,
          a.direction
        FROM magent_action a
        INNER JOIN magent_message m ON m.message_id = a.message_id
        INNER JOIN magent_run r ON r.run_id = m.run_id
        ${whereSql}
        ORDER BY r.session_id ASC, r.run_seq ASC, m.seq_in_run ASC, a.step_index ASC
        `,
        whereParams,
      ),
    ]);

    if (!runRows?.length) {
      return [];
    }

    const actionsByMessageId = new Map<number, PredictionParsed[]>();
    for (const row of actionRows || []) {
      const actionInputs =
        parseJsonValue<Record<string, unknown>>(row.action_inputs_json) || {};

      if (actionInputs.content == null && row.content_text != null) {
        actionInputs.content = row.content_text;
      }
      if (actionInputs.start_box == null && row.start_box != null) {
        actionInputs.start_box = row.start_box;
      }
      if (actionInputs.end_box == null && row.end_box != null) {
        actionInputs.end_box = row.end_box;
      }
      if (actionInputs.key == null && row.key_str != null) {
        actionInputs.key = row.key_str;
      }
      if (actionInputs.direction == null && row.direction != null) {
        actionInputs.direction = row.direction;
      }

      const current = actionsByMessageId.get(Number(row.message_id)) || [];
      current.push({
        action_type: String(row.action_type || ''),
        thought: row.thought || '',
        reflection: row.reflection || null,
        action_inputs: actionInputs,
      });
      actionsByMessageId.set(Number(row.message_id), current);
    }

    const runsById = new Map<string, RecordsKnowledgeBaseRun>();
    const runState = new Map<
      string,
      {
        nextStepSeq: number;
        lastScreenshot?: {
          relPath: string;
          mime: string;
          screenshotContext: Record<string, unknown> | null;
        };
      }
    >();

    for (const row of runRows || []) {
      const run = {
        sessionId: String(row.session_id),
        runId: String(row.run_id),
        runSeq: Number(row.run_seq),
        source: row.source === 'idb' ? 'idb' : 'live',
        sourceKey: String(row.source_key),
        instructionText: String(row.instruction_text ?? ''),
        operator: String(row.operator ?? ''),
        status: String(row.status ?? 'end'),
        startedAtMs: Number(row.started_at_ms ?? Date.now()),
        endedAtMs:
          row.ended_at_ms != null ? Number(row.ended_at_ms) : null,
        conversations: [],
        steps: [],
      } satisfies RecordsKnowledgeBaseRun;

      runsById.set(run.runId, run);
      runState.set(run.runId, { nextStepSeq: 0 });
    }

    for (const row of messageRows || []) {
      const run = runsById.get(String(row.run_id));
      const state = runState.get(String(row.run_id));
      if (!run || !state) continue;

      const rawConversation =
        parseJsonValue<Record<string, unknown>>(row.raw_json) || {};
      const screenshotContext =
        parseJsonValue<Record<string, unknown>>(row.screenshot_context_json) ||
        parseJsonValue<Record<string, unknown>>(rawConversation.screenshotContext) ||
        null;

      if (screenshotContext && typeof screenshotContext === 'object') {
        if (!screenshotContext.mime) {
          screenshotContext.mime =
            row.screenshot_mime || row.som_mime || 'image/jpeg';
        }
        if (
          !screenshotContext.size &&
          row.screenshot_width != null &&
          row.screenshot_height != null
        ) {
          screenshotContext.size = {
            width: Number(row.screenshot_width),
            height: Number(row.screenshot_height),
          };
        }
        if (
          screenshotContext.scaleFactor == null &&
          row.screenshot_scale_factor != null
        ) {
          screenshotContext.scaleFactor = Number(row.screenshot_scale_factor);
        }
      }

      const predictionParsed =
        actionsByMessageId.get(Number(row.message_id)) ||
        (Array.isArray(rawConversation.predictionParsed)
          ? (rawConversation.predictionParsed as PredictionParsed[])
          : null);

      const timingStart =
        row.timing_start_ms != null ? Number(row.timing_start_ms) : null;
      const timingEnd =
        row.timing_end_ms != null ? Number(row.timing_end_ms) : null;
      const timingCost =
        row.timing_cost_ms != null
          ? Number(row.timing_cost_ms)
          : timingStart != null && timingEnd != null
            ? timingEnd - timingStart
            : null;
      const timing =
        timingStart != null || timingEnd != null || timingCost != null
          ? {
              start: timingStart ?? timingEnd ?? run.startedAtMs,
              end: timingEnd ?? timingStart ?? run.startedAtMs,
              cost: timingCost ?? 0,
            }
          : null;

      const screenshotRelPath =
        row.screenshot_rel_path != null
          ? String(row.screenshot_rel_path)
          : null;
      const somRelPath =
        row.som_rel_path != null ? String(row.som_rel_path) : null;
      const screenshotMime =
        row.screenshot_mime != null
          ? String(row.screenshot_mime)
          : row.som_mime != null
            ? String(row.som_mime)
            : screenshotContext?.mime != null
              ? String(screenshotContext.mime)
              : null;
      const valueIsImage = !!row.value_is_image;

      run.conversations.push({
        seqInRun: Number(row.seq_in_run),
        role: row.role === 'human' ? 'human' : 'gpt',
        valueText: String(row.value_text ?? ''),
        valueIsImage,
        timing,
        screenshotContext,
        screenshotMime,
        screenshotRelPath,
        somRelPath,
        predictionParsed,
        createdAtMs: Number(row.created_at_ms ?? Date.now()),
      });

      if (valueIsImage && screenshotRelPath) {
        state.lastScreenshot = {
          relPath: screenshotRelPath,
          mime: screenshotMime || 'image/jpeg',
          screenshotContext,
        };
      }

      if (
        row.role === 'gpt' &&
        Array.isArray(predictionParsed) &&
        predictionParsed.length > 0
      ) {
        state.nextStepSeq += 1;

        run.steps.push({
          docId: `step:${run.sessionId}:${run.runId}:${state.nextStepSeq}`,
          sessionId: run.sessionId,
          runId: run.runId,
          stepSeq: state.nextStepSeq,
          runStartedAtMs: run.startedAtMs,
          operator: run.operator,
          instructionText: run.instructionText,
          assistantSummary: String(row.value_text ?? ''),
          actions: predictionParsed,
          beforeImageRelPath: state.lastScreenshot?.relPath ?? null,
          beforeImageMime: state.lastScreenshot?.mime ?? null,
          somRelPath,
          screenshotContext: state.lastScreenshot?.screenshotContext ?? null,
          timing,
          createdAtMs: Number(row.created_at_ms ?? Date.now()),
        });
      }
    }

    return (runRows || [])
      .map((row) => runsById.get(String(row.run_id)))
      .filter((run): run is RecordsKnowledgeBaseRun => !!run);
  }

  public async listKnowledgeBaseRuns(): Promise<RecordsKnowledgeBaseRun[]> {
    return await this.queryKnowledgeBaseRuns();
  }

  public async getKnowledgeBaseRun(
    runId: string,
  ): Promise<RecordsKnowledgeBaseRun | null> {
    const runs = await this.queryKnowledgeBaseRuns(runId);
    return runs[0] || null;
  }

  public async getKnowledgeBaseRunReplay(
    runId: string,
  ): Promise<RecordsKnowledgeBaseRunReplay | null> {
    const run = await this.getKnowledgeBaseRun(runId);
    if (!run) return null;

    const artifactCache = new Map<string, Promise<string | null>>();
    const getArtifact = (relPath: string | null | undefined) => {
      if (!relPath) return Promise.resolve(null);
      const cached = artifactCache.get(relPath);
      if (cached) return cached;

      const pending = this.readArtifactBase64(relPath);
      artifactCache.set(relPath, pending);
      return pending;
    };

    const conversations = await Promise.all(
      run.conversations.map(async (conversation) => {
        const screenshotContext = conversation.screenshotContext
          ? { ...conversation.screenshotContext }
          : null;

        if (screenshotContext && !screenshotContext.mime && conversation.screenshotMime) {
          screenshotContext.mime = conversation.screenshotMime;
        }

        const screenshotBase64 = await getArtifact(conversation.screenshotRelPath);
        const screenshotBase64WithElementMarker = await getArtifact(
          conversation.somRelPath,
        );

        return {
          from: conversation.role,
          value: conversation.valueIsImage ? '<image>' : conversation.valueText,
          timing: conversation.timing || undefined,
          screenshotBase64: screenshotBase64 || undefined,
          screenshotContext:
            screenshotContext && Object.keys(screenshotContext).length > 0
              ? (screenshotContext as ConversationWithSoM['screenshotContext'])
              : undefined,
          predictionParsed: conversation.predictionParsed || undefined,
          screenshotBase64WithElementMarker:
            screenshotBase64WithElementMarker || undefined,
        } satisfies ConversationWithSoM;
      }),
    );

    return {
      ...run,
      conversations,
    };
  }

  // ---- Migration APIs (from IndexedDB) ----

  public async migrateUpsertSession(input: UpsertSessionInput) {
    if (!this.isEnabled) throw new Error('records not enabled');
    await this.upsertSession(input);
  }

  public async migrateImportRunChunk(input: {
    sessionId: string;
    sessionName: string;
    sessionOperator: string;
    sessionMetaJson?: unknown;
    sessionCreatedAtMs?: number;
    sessionUpdatedAtMs?: number;
    runStartedAtMs: number;
    instructionText: string;
    startSeqInRun: number;
    messages: ConversationWithSoM[];
    finalize?: boolean;
    status?: StatusEnum;
    endedAtMs?: number;
  }): Promise<RunRef> {
    if (!this.isEnabled) throw new Error('records not enabled');
    if (this.activeRun) {
      throw new Error(
        'Records migration is not allowed while a run is being recorded. Please stop the agent and try again.',
      );
    }

    const source: RunIdentity['source'] = 'idb';
    const sourceKey = String(input.runStartedAtMs);

    await this.upsertSession({
      sessionId: input.sessionId,
      name: input.sessionName,
      operator: input.sessionOperator,
      metaJson: input.sessionMetaJson,
      createdAtMs: input.sessionCreatedAtMs,
      updatedAtMs: input.sessionUpdatedAtMs ?? input.runStartedAtMs,
    });

    const runRef = await this.createOrGetRun({
      sessionId: input.sessionId,
      source,
      sourceKey,
      instructionText: input.instructionText,
      operator: input.sessionOperator,
      startedAtMs: input.runStartedAtMs,
      settingsSnapshotJson: null,
    });

    for (let i = 0; i < input.messages.length; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await this.persistConversationToRun({
        sessionId: runRef.sessionId,
        runId: runRef.runId,
        runSeq: runRef.runSeq,
        seqInRun: input.startSeqInRun + i,
        conv: input.messages[i]!,
      });
    }

    if (input.finalize && input.status) {
      const lastEndMs =
        clampInt(input.messages[input.messages.length - 1]?.timing?.end) ??
        null;
      await this.updateRunById({
        runId: runRef.runId,
        status: input.status,
        endedAtMs: input.endedAtMs ?? lastEndMs ?? Date.now(),
      });
    }

    return runRef;
  }

  public async migrateImportRun(input: {
    sessionId: string;
    sessionName: string;
    sessionOperator: string;
    sessionMetaJson?: unknown;
    runStartedAtMs: number;
    instructionText: string;
    status: StatusEnum;
    messages: ConversationWithSoM[];
  }): Promise<RunRef> {
    return await this.migrateImportRunChunk({
      ...input,
      startSeqInRun: 1,
      finalize: true,
      status: input.status,
      endedAtMs:
        clampInt(input.messages[input.messages.length - 1]?.timing?.end) ??
        Date.now(),
    });
  }
}

export const recordsService = RecordsService.getInstance();
