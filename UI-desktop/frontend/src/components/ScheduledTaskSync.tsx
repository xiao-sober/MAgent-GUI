import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { useScheduledTaskStore } from '@renderer/store/scheduledTasks';
import { useSessionStore } from '@renderer/store/session';
import {
  getScheduledTaskToastMessage,
  type ScheduledTask,
} from '@renderer/utils/scheduledTasks';

const POLL_INTERVAL_MS = 10_000;

export function ScheduledTaskSync() {
  const tasks = useScheduledTaskStore((state) => state.tasks);
  const hasLoaded = useScheduledTaskStore((state) => state.hasLoaded);
  const refreshTasks = useScheduledTaskStore((state) => state.refreshTasks);
  const previousTasksRef = useRef<Map<string, ScheduledTaskStatusSnapshot>>(
    new Map(),
  );

  useEffect(() => {
    void refreshTasks();

    const intervalId = window.setInterval(() => {
      void refreshTasks({ silent: true });
    }, POLL_INTERVAL_MS);

    const handleWindowFocus = () => {
      void refreshTasks({ silent: true });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshTasks({ silent: true });
      }
    };

    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refreshTasks]);

  useEffect(() => {
    if (!hasLoaded) {
      return;
    }

    const previousTasks = previousTasksRef.current;
    if (previousTasks.size === 0) {
      previousTasksRef.current = createTaskSnapshot(tasks);
      return;
    }

    let shouldRefreshSessions = false;

    for (const task of tasks) {
      const previousTask = previousTasks.get(task.id);
      if (!previousTask || previousTask.status === task.status) {
        continue;
      }

      shouldRefreshSessions = true;

      const toastPayload = getScheduledTaskToastMessage(task);
      if (toastPayload) {
        if (toastPayload.level === 'success') {
          toast.success(toastPayload.message);
        } else if (toastPayload.level === 'error') {
          toast.error(task.lastError || toastPayload.message);
        } else {
          toast.info(toastPayload.message);
        }
      }

      if (
        useSessionStore.getState().currentSessionId === task.sessionId &&
        task.status !== 'pending' &&
        task.status !== 'running'
      ) {
        void useSessionStore.getState().getMessages(task.sessionId);
      }
    }

    if (shouldRefreshSessions) {
      void useSessionStore.getState().fetchSessions();
    }

    previousTasksRef.current = createTaskSnapshot(tasks);
  }, [hasLoaded, tasks]);

  return null;
}

interface ScheduledTaskStatusSnapshot {
  status: ScheduledTask['status'];
  updatedAtMs: number;
}

function createTaskSnapshot(tasks: ScheduledTask[]) {
  return new Map(
    tasks.map((task) => [
      task.id,
      {
        status: task.status,
        updatedAtMs: task.updatedAtMs,
      },
    ]),
  );
}
