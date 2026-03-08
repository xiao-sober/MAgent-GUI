/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { initIpc } from '@ui-tars/electron-ipc/main';
import { StatusEnum, Conversation, Message } from '@ui-tars/shared/types';
import { store } from '@main/store/create';
import { showWindow } from '@main/window/index';

import { closeScreenMarker } from '@main/window/ScreenMarker';
import { GUIAgent } from '@ui-tars/sdk';
import { Operator } from '@ui-tars/sdk/core';
import { recordsService } from '@main/services/records/recordsService';
import { knowledgeBaseService } from '@main/services/kb/knowledgeBaseService';
import { executeAgentRun } from '@main/services/agentExecution';
import { scheduledAgentTaskService } from '@main/services/scheduledAgentTaskService';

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
      await executeAgentRun({
        sessionId: input.sessionId,
        instructionTimingStartMs: input.instructionTimingStartMs,
      });
    }),
  scheduleAgentRun: t.procedure
    .input<{
      sessionId: string;
      instruction: string;
      sessionHistoryMessages?: Message[];
    }>()
    .handle(async ({ input }) => {
      return scheduledAgentTaskService.createTask({
        sessionId: input.sessionId,
        instruction: input.instruction,
        sessionHistoryMessages: input.sessionHistoryMessages,
      });
    }),
  listScheduledAgentRuns: t.procedure
    .input<{ sessionId?: string }>()
    .handle(async ({ input }) => {
      return scheduledAgentTaskService.listTasks({
        sessionId: input.sessionId,
      });
    }),
  cancelScheduledAgentRun: t.procedure
    .input<{ taskId: string }>()
    .handle(async ({ input }) => {
      return scheduledAgentTaskService.cancelTask(input.taskId);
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
    .input<{ messages: Conversation[]; sessionId?: string }>()
    .handle(async ({ input }) => {
      store.setState({
        messages: input.messages,
        ...(input.sessionId != null
          ? {
              activeSessionId: input.sessionId,
            }
          : {}),
      });
    }),
  setSessionHistoryMessages: t.procedure
    .input<{ messages: Message[] }>()
    .handle(async ({ input }) => {
      store.setState({ sessionHistoryMessages: input.messages });
    }),
  clearHistory: t.procedure.input<void>().handle(async () => {
    store.setState({
      activeSessionId: '',
      status: StatusEnum.END,
      messages: [],
      sessionHistoryMessages: [],
      thinking: false,
      errorMsg: null,
      instructions: '',
    });
  }),
});
