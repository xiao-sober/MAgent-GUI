/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { initIpc } from '@ui-tars/electron-ipc/main';
import { StatusEnum, Conversation, Message } from '@ui-tars/shared/types';
import { store } from '@main/store/create';
import { runAgent } from '@main/services/runAgent';
import { showWindow } from '@main/window/index';
import { logger } from '@main/logger';

import { closeScreenMarker } from '@main/window/ScreenMarker';
import { GUIAgent } from '@ui-tars/sdk';
import { Operator } from '@ui-tars/sdk/core';
import { recordsService } from '@main/services/records/recordsService';
import { SettingStore } from '@main/store/setting';
import { knowledgeBaseService } from '@main/services/kb/knowledgeBaseService';

const t = initIpc.create();

export class GUIAgentManager {
  private static instance: GUIAgentManager;
  private currentAgent: GUIAgent<Operator> | null = null;

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  private constructor() {}

  public static getInstance(): GUIAgentManager {
    if (!GUIAgentManager.instance) {
      GUIAgentManager.instance = new GUIAgentManager();
    }
    return GUIAgentManager.instance;
  }

  public setAgent(agent: GUIAgent<Operator>) {
    this.currentAgent = agent;
  }

  public getAgent(): GUIAgent<Operator> | null {
    return this.currentAgent;
  }

  public clearAgent() {
    this.currentAgent = null;
  }
}

export const agentRoute = t.router({
  runAgent: t.procedure
    .input<{ sessionId: string; instructionTimingStartMs?: number }>()
    .handle(async ({ input }) => {
    const { thinking } = store.getState();
    if (thinking) {
      return;
    }

    store.setState({
      abortController: new AbortController(),
      thinking: true,
      errorMsg: null,
    });

    const instructions = store.getState().instructions || '';
    const settings = SettingStore.getStore();

    const recordsRun = await recordsService.beginLiveRun({
      sessionId: input.sessionId,
      sessionName: instructions,
      sessionOperator: settings.operator,
      instructionText: instructions,
      instructionTimingStartMs: input.instructionTimingStartMs,
    });

    await knowledgeBaseService.beginLiveRun({
      sessionId: input.sessionId,
      instructionText: instructions,
      operator: settings.operator,
      startedAtMs: input.instructionTimingStartMs,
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
      logger.error('[agentRoute.runAgent] uncaught error:', error);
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
  }),
  pauseRun: t.procedure.input<void>().handle(async () => {
    const guiAgent = GUIAgentManager.getInstance().getAgent();
    if (guiAgent instanceof GUIAgent) {
      guiAgent.pause();
      store.setState({ thinking: false });
    }
  }),
  resumeRun: t.procedure.input<void>().handle(async () => {
    const guiAgent = GUIAgentManager.getInstance().getAgent();
    if (guiAgent instanceof GUIAgent) {
      guiAgent.resume();
      store.setState({ thinking: false });
    }
  }),
  stopRun: t.procedure.input<void>().handle(async () => {
    const { abortController } = store.getState();
    store.setState({ status: StatusEnum.END, thinking: false });

    showWindow();

    abortController?.abort();
    const guiAgent = GUIAgentManager.getInstance().getAgent();
    if (guiAgent instanceof GUIAgent) {
      guiAgent.resume();
      guiAgent.stop();
    }

    closeScreenMarker();

    const { restUserData, errorMsg } = store.getState();
    let errorJson: unknown = null;
    if (errorMsg) {
      try {
        errorJson = JSON.parse(errorMsg);
      } catch {
        errorJson = { message: errorMsg };
      }
    }

    await recordsService.endActiveRun({
      status: StatusEnum.END,
      restUserData,
      errorJson,
      endedAtMs: Date.now(),
    });

    await knowledgeBaseService.endActiveRun({
      status: 'end',
      endedAtMs: Date.now(),
    });
  }),
  setInstructions: t.procedure
    .input<{ instructions: string }>()
    .handle(async ({ input }) => {
      store.setState({ instructions: input.instructions });
    }),
  setMessages: t.procedure
    .input<{ messages: Conversation[] }>()
    .handle(async ({ input }) => {
      store.setState({ messages: input.messages });
    }),
  setSessionHistoryMessages: t.procedure
    .input<{ messages: Message[] }>()
    .handle(async ({ input }) => {
      store.setState({ sessionHistoryMessages: input.messages });
    }),
  clearHistory: t.procedure.input<void>().handle(async () => {
    store.setState({
      status: StatusEnum.END,
      messages: [],
      thinking: false,
      errorMsg: null,
      instructions: '',
    });
  }),
});
