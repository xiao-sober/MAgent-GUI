/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { initIpc } from '@ui-tars/electron-ipc/main';
import type { StatusEnum } from '@ui-tars/shared/types';

import type { ConversationWithSoM } from '@main/shared/types';
import { recordsService } from '@main/services/records/recordsService';

const t = initIpc.create();

export const recordsRoute = t.router({
  recordsGetStatus: t.procedure.input<void>().handle(async () => {
    await recordsService.init();
    return recordsService.getStatus();
  }),

  recordsListSessions: t.procedure.input<void>().handle(async () => {
    await recordsService.init();
    return await recordsService.listSessions();
  }),

  recordsGetSession: t.procedure
    .input<{ sessionId: string }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.getSession(input.sessionId);
    }),

  recordsUpsertSession: t.procedure
    .input<{
      sessionId: string;
      name: string;
      operator: string;
      metaJson?: unknown;
      createdAtMs?: number;
      updatedAtMs?: number;
    }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.upsertSessionRecord({
        sessionId: input.sessionId,
        name: input.name,
        operator: input.operator,
        metaJson: input.metaJson,
        createdAtMs: input.createdAtMs,
        updatedAtMs: input.updatedAtMs,
      });
    }),

  recordsDeleteSession: t.procedure
    .input<{ sessionId: string }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.deleteSessionRecord(input.sessionId);
    }),

  recordsClearSessionMessages: t.procedure
    .input<{ sessionId: string }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.clearSessionRuns(input.sessionId);
    }),

  recordsGetSessionMessages: t.procedure
    .input<{ sessionId: string }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.getSessionMessages(input.sessionId);
    }),

  recordsGetKnowledgeBaseRun: t.procedure
    .input<{ runId: string }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.getKnowledgeBaseRunReplay(input.runId);
    }),

  recordsMigrateImportRunChunk: t.procedure
    .input<{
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
    }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.migrateImportRunChunk({
        sessionId: input.sessionId,
        sessionName: input.sessionName,
        sessionOperator: input.sessionOperator,
        sessionMetaJson: input.sessionMetaJson,
        sessionCreatedAtMs: input.sessionCreatedAtMs,
        sessionUpdatedAtMs: input.sessionUpdatedAtMs,
        runStartedAtMs: input.runStartedAtMs,
        instructionText: input.instructionText,
        startSeqInRun: input.startSeqInRun,
        messages: input.messages,
        finalize: input.finalize,
        status: input.status,
        endedAtMs: input.endedAtMs,
      });
    }),

  recordsMigrateImportRun: t.procedure
    .input<{
      sessionId: string;
      sessionName: string;
      sessionOperator: string;
      sessionMetaJson?: unknown;
      runStartedAtMs: number;
      instructionText: string;
      status: StatusEnum;
      messages: ConversationWithSoM[];
    }>()
    .handle(async ({ input }) => {
      await recordsService.init();
      return await recordsService.migrateImportRun({
        sessionId: input.sessionId,
        sessionName: input.sessionName,
        sessionOperator: input.sessionOperator,
        sessionMetaJson: input.sessionMetaJson,
        runStartedAtMs: input.runStartedAtMs,
        instructionText: input.instructionText,
        status: input.status,
        messages: input.messages,
      });
    }),
});
