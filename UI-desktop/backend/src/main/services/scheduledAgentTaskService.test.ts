/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusEnum } from '@ui-tars/shared/types';

const storeState = {
  thinking: false,
};

class MockElectronStore<T extends Record<string, unknown>> {
  static data: Record<string, unknown> = {};

  constructor(options?: { defaults?: T }) {
    if (options?.defaults) {
      MockElectronStore.data = structuredClone(options.defaults);
    }
  }

  get<K extends keyof T>(key: K): T[K] {
    return MockElectronStore.data[key as string] as T[K];
  }

  set<K extends keyof T>(key: K, value: T[K]) {
    MockElectronStore.data[key as string] = value;
  }
}

const executeAgentRun = vi.fn();

vi.mock('electron-store', () => ({
  default: MockElectronStore,
}));

vi.mock('@main/store/create', () => ({
  store: {
    getState: () => storeState,
  },
}));

vi.mock('@main/logger', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('./agentExecution', () => ({
  executeAgentRun,
}));

describe('scheduledAgentTaskService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-08T06:00:00.000Z'));
    MockElectronStore.data = {};
    storeState.thinking = false;
    executeAgentRun.mockReset();
    executeAgentRun.mockResolvedValue({
      started: true,
      status: StatusEnum.END,
      errorMsg: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  it('creates and cancels a pending task', async () => {
    const { scheduledAgentTaskService } = await import(
      './scheduledAgentTaskService'
    );

    scheduledAgentTaskService.init();
    const task = scheduledAgentTaskService.createTask({
      sessionId: 'session-1',
      instruction: '一分钟后帮我打开浏览器',
      sessionHistoryMessages: [],
    });

    expect(task.status).toBe('pending');
    expect(
      scheduledAgentTaskService.listTasks({ sessionId: 'session-1' }),
    ).toHaveLength(1);
    expect(scheduledAgentTaskService.cancelTask(task.id)).toBe(true);
    expect(
      scheduledAgentTaskService.listTasks({ sessionId: 'session-1' })[0]?.status,
    ).toBe('canceled');
  });

  it('rejects schedule-only instructions without a task body', async () => {
    const { scheduledAgentTaskService } = await import(
      './scheduledAgentTaskService'
    );

    scheduledAgentTaskService.init();
    expect(() =>
      scheduledAgentTaskService.createTask({
        sessionId: 'session-1',
        instruction: 'in 1 minute',
        sessionHistoryMessages: [],
      }),
    ).toThrow('Scheduled instruction must include a task to execute.');
  });

  it('executes a due task after restoration', async () => {
    const { scheduledAgentTaskService } = await import(
      './scheduledAgentTaskService'
    );

    scheduledAgentTaskService.init();
    scheduledAgentTaskService.createTask({
      sessionId: 'session-2',
      instruction: '一分钟后帮我打开浏览器',
      sessionHistoryMessages: [{ from: 'human', value: '历史上下文' }],
    });

    await vi.advanceTimersByTimeAsync(60_000);

    expect(executeAgentRun).toHaveBeenCalledTimes(1);
    expect(executeAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-2',
        instructions: '一分钟后帮我打开浏览器',
      }),
    );
    expect(
      scheduledAgentTaskService.listTasks({ sessionId: 'session-2' })[0]?.status,
    ).toBe('completed');
  });
});
