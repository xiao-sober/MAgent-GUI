/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { randomUUID } from 'node:crypto';

import ElectronStore from 'electron-store';
import {
  parseScheduledTaskIntent,
  type ScheduledTaskIntent,
} from '@ui-tars/shared/utils';
import { Conversation, Message, StatusEnum } from '@ui-tars/shared/types';

import { logger } from '@main/logger';
import { store } from '@main/store/create';

import { executeAgentRun } from './agentExecution';

const BUSY_RETRY_DELAY_MS = 10_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

export type ScheduledAgentTaskStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'needs_user';

export interface ScheduledAgentTask {
  id: string;
  sessionId: string;
  originalInstruction: string;
  taskInstruction: string;
  executeAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  status: ScheduledAgentTaskStatus;
  sessionHistoryMessages: Message[];
  startedAtMs?: number;
  finishedAtMs?: number;
  lastError?: string;
}

interface ScheduledAgentTaskStoreData {
  tasks: ScheduledAgentTask[];
}

export interface CreateScheduledAgentTaskParams {
  sessionId: string;
  instruction: string;
  sessionHistoryMessages?: Message[];
}

class ScheduledAgentTaskService {
  private taskStore: ElectronStore<ScheduledAgentTaskStoreData> | null = null;

  private initialized = false;

  private timers = new Map<string, NodeJS.Timeout>();

  public init() {
    if (this.initialized) {
      return;
    }

    this.taskStore = new ElectronStore<ScheduledAgentTaskStoreData>({
      name: 'magent.scheduled-tasks',
      defaults: {
        tasks: [],
      },
    });
    this.initialized = true;

    const tasks = this.taskStore.get('tasks') || [];
    let didRepair = false;
    const repairedTasks = tasks.map((task) => {
      if (task.status === 'running') {
        didRepair = true;
        return {
          ...task,
          status: 'pending' as const,
          updatedAtMs: Date.now(),
          lastError:
            task.lastError ||
            'Recovered after app restart while the task was previously running.',
        };
      }
      return task;
    });

    if (didRepair) {
      this.taskStore.set('tasks', repairedTasks);
    }

    this.listTasks({ statuses: ['pending'] }).forEach((task) => {
      this.scheduleTask(task);
    });
  }

  public dispose() {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
  }

  public createTask(
    params: CreateScheduledAgentTaskParams,
  ): ScheduledAgentTask & ScheduledTaskIntent {
    this.ensureInitialized();

    const scheduledIntent = parseScheduledTaskIntent(params.instruction);
    if (!scheduledIntent) {
      throw new Error('Instruction does not contain a supported schedule.');
    }

    const originalInstruction = params.instruction.trim();
    const remainingInstruction = originalInstruction
      .replace(scheduledIntent.matchedText, '')
      .trim();
    if (!remainingInstruction) {
      throw new Error('Scheduled instruction must include a task to execute.');
    }

    const nowMs = Date.now();
    const task: ScheduledAgentTask = {
      id: randomUUID(),
      sessionId: params.sessionId,
      originalInstruction,
      taskInstruction: scheduledIntent.taskInstruction,
      executeAtMs: scheduledIntent.executeAtMs,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      status: 'pending',
      sessionHistoryMessages: params.sessionHistoryMessages || [],
    };

    this.updateTasks((tasks) => [task, ...tasks]);
    this.scheduleTask(task);

    return {
      ...task,
      delayMs: scheduledIntent.delayMs,
      matchedText: scheduledIntent.matchedText,
      taskInstruction: scheduledIntent.taskInstruction,
      executeAtMs: scheduledIntent.executeAtMs,
    };
  }

  public listTasks(filter?: {
    sessionId?: string;
    statuses?: ScheduledAgentTaskStatus[];
  }): ScheduledAgentTask[] {
    this.ensureInitialized();

    return [...(this.taskStore!.get('tasks') || [])]
      .filter((task) =>
        filter?.sessionId ? task.sessionId === filter.sessionId : true,
      )
      .filter((task) =>
        filter?.statuses?.length ? filter.statuses.includes(task.status) : true,
      )
      .sort((a, b) => a.executeAtMs - b.executeAtMs);
  }

  public cancelTask(taskId: string): boolean {
    this.ensureInitialized();
    const task = this.getTask(taskId);
    if (!task || task.status !== 'pending') {
      return false;
    }

    this.clearTimer(taskId);
    this.patchTask(taskId, {
      status: 'canceled',
      updatedAtMs: Date.now(),
      finishedAtMs: Date.now(),
    });
    return true;
  }

  private ensureInitialized() {
    if (!this.initialized) {
      this.init();
    }
  }

  private getTask(taskId: string): ScheduledAgentTask | undefined {
    return (this.taskStore?.get('tasks') || []).find((task) => task.id === taskId);
  }

  private updateTasks(
    updater: (tasks: ScheduledAgentTask[]) => ScheduledAgentTask[],
  ) {
    const tasks = this.taskStore!.get('tasks') || [];
    this.taskStore!.set('tasks', updater(tasks));
  }

  private patchTask(taskId: string, patch: Partial<ScheduledAgentTask>) {
    this.updateTasks((tasks) =>
      tasks.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
    );
  }

  private clearTimer(taskId: string) {
    const existingTimer = this.timers.get(taskId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.timers.delete(taskId);
    }
  }

  private scheduleTask(task: ScheduledAgentTask) {
    if (task.status !== 'pending') {
      return;
    }

    this.clearTimer(task.id);

    const remainingMs = task.executeAtMs - Date.now();
    const delayMs = Math.min(
      Math.max(0, remainingMs),
      MAX_TIMER_DELAY_MS,
    );

    this.timers.set(
      task.id,
      setTimeout(() => {
        void this.handleTaskTimer(task.id);
      }, delayMs),
    );
  }

  private async handleTaskTimer(taskId: string) {
    const task = this.getTask(taskId);
    if (!task || task.status !== 'pending') {
      this.clearTimer(taskId);
      return;
    }

    if (task.executeAtMs > Date.now()) {
      this.scheduleTask(task);
      return;
    }

    if (store.getState().thinking) {
      this.timers.set(
        taskId,
        setTimeout(() => {
          void this.handleTaskTimer(taskId);
        }, BUSY_RETRY_DELAY_MS),
      );
      return;
    }

    this.clearTimer(taskId);
    await this.executeTask(taskId);
  }

  private async executeTask(taskId: string) {
    const task = this.getTask(taskId);
    if (!task || task.status !== 'pending') {
      return;
    }

    const startedAtMs = Date.now();
    this.patchTask(taskId, {
      status: 'running',
      updatedAtMs: startedAtMs,
      startedAtMs,
      lastError: undefined,
    });

    const initialMessages: Conversation[] = [
      {
        from: 'human',
        value: task.originalInstruction,
        timing: {
          start: startedAtMs,
          end: startedAtMs,
          cost: 0,
        },
      },
    ];

    try {
      const result = await executeAgentRun({
        sessionId: task.sessionId,
        instructionTimingStartMs: startedAtMs,
        instructions: task.originalInstruction,
        messages: initialMessages,
        sessionHistoryMessages: task.sessionHistoryMessages,
      });

      const finishedAtMs = Date.now();
      if (!result.started) {
        this.patchTask(taskId, {
          status: 'pending',
          updatedAtMs: finishedAtMs,
          lastError: 'Task execution was deferred because another run was active.',
        });
        this.timers.set(
          taskId,
          setTimeout(() => {
            void this.handleTaskTimer(taskId);
          }, BUSY_RETRY_DELAY_MS),
        );
        return;
      }

      const nextStatus: ScheduledAgentTaskStatus =
        result.status === StatusEnum.ERROR
          ? 'failed'
          : result.status === StatusEnum.CALL_USER
            ? 'needs_user'
            : 'completed';

      this.patchTask(taskId, {
        status: nextStatus,
        updatedAtMs: finishedAtMs,
        finishedAtMs,
        lastError: result.errorMsg || undefined,
      });
    } catch (error) {
      const finishedAtMs = Date.now();
      logger.error('[scheduledAgentTaskService.executeTask] failed', error);
      this.patchTask(taskId, {
        status: 'failed',
        updatedAtMs: finishedAtMs,
        finishedAtMs,
        lastError: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export const scheduledAgentTaskService = new ScheduledAgentTaskService();
