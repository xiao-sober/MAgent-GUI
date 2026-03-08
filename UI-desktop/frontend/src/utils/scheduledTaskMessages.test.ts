import { describe, expect, it } from 'vitest';

import type { ScheduledTask } from './scheduledTasks';
import {
  createScheduledTaskPreviewMessages,
  mergeScheduledTaskMessages,
} from './scheduledTaskMessages';

function createTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: 'task-1',
    sessionId: 'session-1',
    originalInstruction: '一分钟后打开浏览器',
    taskInstruction: '打开浏览器',
    executeAtMs: 1_700_000_060_000,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_000_000,
    status: 'pending',
    sessionHistoryMessages: [],
    ...overrides,
  };
}

describe('mergeScheduledTaskMessages', () => {
  it('appends scheduled preview messages when no persisted run exists yet', () => {
    const task = createTask();

    const merged = mergeScheduledTaskMessages([], [task]);

    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      from: 'human',
      value: task.originalInstruction,
    });
    expect(merged[1]).toMatchObject({
      from: 'gpt',
    });
    expect(merged[1]?.value).toContain('打开浏览器');
  });

  it('inserts the scheduled confirmation after the matching human message', () => {
    const task = createTask({ status: 'completed' });
    const baseMessages = [
      {
        from: 'human' as const,
        value: task.originalInstruction,
        timing: { start: task.executeAtMs, end: task.executeAtMs, cost: 0 },
      },
      {
        from: 'gpt' as const,
        value: '浏览器已打开',
        timing: { start: task.executeAtMs + 1, end: task.executeAtMs + 1, cost: 0 },
      },
    ];

    const merged = mergeScheduledTaskMessages(baseMessages, [task]);

    expect(merged).toHaveLength(3);
    expect(merged[0]?.value).toBe(task.originalInstruction);
    expect(merged[1]?.from).toBe('gpt');
    expect(merged[1]?.value).toContain('已安排延时执行');
    expect(merged[2]?.value).toBe('浏览器已打开');
  });

  it('rebuilds synthetic messages without duplicating them on repeated loads', () => {
    const task = createTask();
    const cachedMessages = createScheduledTaskPreviewMessages(task);

    const merged = mergeScheduledTaskMessages(cachedMessages, [task]);

    expect(merged).toHaveLength(2);
    expect(merged[0]?.value).toBe(task.originalInstruction);
    expect(merged[1]?.value).toBe(cachedMessages[1]?.value);
  });
});
