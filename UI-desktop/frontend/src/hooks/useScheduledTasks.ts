import { useMemo } from 'react';

import { useScheduledTaskStore } from '@renderer/store/scheduledTasks';
import {
  createScheduledTaskCounts,
  getActiveScheduledTaskCount,
  sortScheduledTasks,
} from '@renderer/utils/scheduledTasks';

export function useScheduledTasks(sessionId?: string) {
  const tasks = useScheduledTaskStore((state) => state.tasks);
  const loading = useScheduledTaskStore((state) => state.loading);
  const hasLoaded = useScheduledTaskStore((state) => state.hasLoaded);
  const error = useScheduledTaskStore((state) => state.error);
  const lastUpdatedAt = useScheduledTaskStore((state) => state.lastUpdatedAt);
  const refreshTasks = useScheduledTaskStore((state) => state.refreshTasks);
  const cancelTask = useScheduledTaskStore((state) => state.cancelTask);

  const filteredTasks = useMemo(() => {
    const scopedTasks = sessionId
      ? tasks.filter((task) => task.sessionId === sessionId)
      : tasks;
    return sortScheduledTasks(scopedTasks);
  }, [sessionId, tasks]);

  const counts = useMemo(
    () => createScheduledTaskCounts(filteredTasks),
    [filteredTasks],
  );

  const activeTaskCount = useMemo(
    () => getActiveScheduledTaskCount(filteredTasks),
    [filteredTasks],
  );

  return {
    tasks: filteredTasks,
    loading,
    hasLoaded,
    error,
    lastUpdatedAt,
    counts,
    activeTaskCount,
    refreshTasks,
    cancelTask,
  };
}
