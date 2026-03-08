/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { StatusEnum, Conversation, Message } from '@ui-tars/shared/types';

import { store } from '@main/store/create';
import { runAgent } from '@main/services/runAgent';
import { logger } from '@main/logger';
import { recordsService } from '@main/services/records/recordsService';
import { SettingStore } from '@main/store/setting';
import { knowledgeBaseService } from '@main/services/kb/knowledgeBaseService';
import type { ConversationWithSoM } from '@main/shared/types';

export interface ExecuteAgentRunParams {
  sessionId: string;
  instructionTimingStartMs?: number;
  instructions?: string;
  messages?: Conversation[];
  sessionHistoryMessages?: Message[];
}

export interface ExecuteAgentRunResult {
  started: boolean;
  status: StatusEnum;
  errorMsg: string | null;
}

export async function executeAgentRun(
  params: ExecuteAgentRunParams,
): Promise<ExecuteAgentRunResult> {
  const { thinking } = store.getState();
  if (thinking) {
    return {
      started: false,
      status: store.getState().status,
      errorMsg: store.getState().errorMsg,
    };
  }

  store.setState({
    abortController: new AbortController(),
    thinking: true,
    errorMsg: null,
    activeSessionId: params.sessionId,
    ...(params.instructions != null
      ? {
          instructions: params.instructions,
        }
      : {}),
    ...(params.messages != null
      ? {
          messages: params.messages as ConversationWithSoM[],
        }
      : {}),
    ...(params.sessionHistoryMessages != null
      ? {
          sessionHistoryMessages: params.sessionHistoryMessages,
        }
      : {}),
  });

  const instructions = store.getState().instructions || '';
  const settings = SettingStore.getStore();

  const recordsRun = await recordsService.beginLiveRun({
    sessionId: params.sessionId,
    sessionName: instructions,
    sessionOperator: settings.operator,
    instructionText: instructions,
    instructionTimingStartMs: params.instructionTimingStartMs,
  });

  await knowledgeBaseService.beginLiveRun({
    sessionId: params.sessionId,
    instructionText: instructions,
    operator: settings.operator,
    startedAtMs: params.instructionTimingStartMs,
    sharedRun: recordsRun
      ? {
          runId: recordsRun.runId,
          runSeq: recordsRun.runSeq,
        }
      : undefined,
  });

  try {
    await runAgent(store.setState, store.getState);
  } catch (error) {
    logger.error('[executeAgentRun] uncaught error:', error);
    store.setState({
      ...store.getState(),
      status: StatusEnum.ERROR,
      errorMsg: error instanceof Error ? error.message : String(error),
    });
  } finally {
    store.setState({ thinking: false });

    const { status, restUserData, errorMsg } = store.getState();
    let errorJson: unknown = null;
    if (errorMsg) {
      try {
        errorJson = JSON.parse(errorMsg);
      } catch {
        errorJson = { message: errorMsg };
      }
    }

    await recordsService.endActiveRun({
      status,
      restUserData,
      errorJson,
      endedAtMs: Date.now(),
    });

    await knowledgeBaseService.endActiveRun({
      status:
        status === StatusEnum.ERROR
          ? 'error'
          : status === StatusEnum.USER_STOPPED
            ? 'user_stopped'
            : 'end',
      endedAtMs: Date.now(),
    });
  }

  return {
    started: true,
    status: store.getState().status,
    errorMsg: store.getState().errorMsg,
  };
}
