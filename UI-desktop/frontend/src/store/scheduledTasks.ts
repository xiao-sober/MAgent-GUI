import { create } from 'zustand';

import { api } from '@renderer/api';
import type { ScheduledTask } from '@renderer/utils/scheduledTasks';

interface ScheduledTaskState {
  tasks: ScheduledTask[];
  loading: boolean;
  hasLoaded: boolean;
  error: Error | null;
  lastUpdatedAt: number | null;
  refreshTasks: (options?: { silent?: boolean }) => Promise<ScheduledTask[]>;
  cancelTask: (taskId: string) => Promise<boolean>;
}

export const useScheduledTaskStore = create<ScheduledTaskState>((set, get) => ({
  tasks: [],
  loading: false,
  hasLoaded: false,
  error: null,
  lastUpdatedAt: null,

  refreshTasks: async (options) => {
    const shouldShowLoading = !options?.silent && !get().hasLoaded;

    set({
      ...(shouldShowLoading ? { loading: true } : {}),
      error: null,
    });

    try {
      const tasks = await api.listScheduledAgentRuns({});
      set({
        tasks,
        loading: false,
        hasLoaded: true,
        lastUpdatedAt: Date.now(),
      });
      return tasks;
    } catch (error) {
      const nextError =
        error instanceof Error
          ? error
          : new Error('Failed to load scheduled tasks');
      set({
        loading: false,
        error: nextError,
      });
      return get().tasks;
    }
  },

  cancelTask: async (taskId) => {
    try {
      const canceled = await api.cancelScheduledAgentRun({ taskId });
      await get().refreshTasks({ silent: true });
      return canceled;
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? error
            : new Error('Failed to cancel scheduled task'),
      });
      return false;
    }
  },
}));
