import { api } from '@renderer/api';

export type ScheduledTaskList = Awaited<
  ReturnType<typeof api.listScheduledAgentRuns>
>;
export type ScheduledTask = ScheduledTaskList extends (infer T)[] ? T : never;
export type ScheduledTaskStatus = ScheduledTask['status'];

export const ACTIVE_SCHEDULED_TASK_STATUSES = [
  'pending',
  'running',
  'needs_user',
] as const satisfies ScheduledTaskStatus[];

export function isActiveScheduledTaskStatus(status: ScheduledTaskStatus) {
  return (
    ACTIVE_SCHEDULED_TASK_STATUSES as readonly ScheduledTaskStatus[]
  ).includes(status);
}

export function formatScheduledTaskTime(timestampMs?: number) {
  if (!timestampMs) {
    return '-';
  }

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestampMs));
}

export function getScheduledTaskStatusLabel(status: ScheduledTaskStatus) {
  switch (status) {
    case 'pending':
      return '待执行';
    case 'running':
      return '执行中';
    case 'completed':
      return '已完成';
    case 'failed':
      return '失败';
    case 'canceled':
      return '已取消';
    case 'needs_user':
      return '待处理';
    default:
      return status;
  }
}

export function getScheduledTaskStatusVariant(status: ScheduledTaskStatus) {
  switch (status) {
    case 'running':
    case 'needs_user':
      return 'default' as const;
    case 'completed':
      return 'secondary' as const;
    case 'failed':
      return 'destructive' as const;
    case 'pending':
    case 'canceled':
    default:
      return 'outline' as const;
  }
}

export function getScheduledTaskStatusPriority(status: ScheduledTaskStatus) {
  switch (status) {
    case 'running':
      return 0;
    case 'pending':
      return 1;
    case 'needs_user':
      return 2;
    case 'failed':
      return 3;
    case 'completed':
      return 4;
    case 'canceled':
    default:
      return 5;
  }
}

export function sortScheduledTasks(tasks: ScheduledTask[]) {
  return [...tasks].sort((left, right) => {
    const priorityDiff =
      getScheduledTaskStatusPriority(left.status) -
      getScheduledTaskStatusPriority(right.status);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    const leftIsActive = isActiveScheduledTaskStatus(left.status);
    const rightIsActive = isActiveScheduledTaskStatus(right.status);

    if (leftIsActive || rightIsActive) {
      return left.executeAtMs - right.executeAtMs;
    }

    return right.updatedAtMs - left.updatedAtMs;
  });
}

export function createScheduledTaskCounts(tasks: ScheduledTask[]) {
  return tasks.reduce<Record<ScheduledTaskStatus, number>>(
    (acc, task) => {
      acc[task.status] += 1;
      return acc;
    },
    {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      canceled: 0,
      needs_user: 0,
    },
  );
}

export function getActiveScheduledTaskCount(tasks: ScheduledTask[]) {
  return tasks.filter((task) => isActiveScheduledTaskStatus(task.status))
    .length;
}

export function getScheduledTaskToastMessage(task: ScheduledTask) {
  const title =
    task.taskInstruction?.trim() ||
    task.originalInstruction?.trim() ||
    '定时任务';

  switch (task.status) {
    case 'running':
      return {
        level: 'info' as const,
        message: `定时任务开始执行：${title}`,
      };
    case 'completed':
      return {
        level: 'success' as const,
        message: `定时任务已完成：${title}`,
      };
    case 'failed':
      return {
        level: 'error' as const,
        message: `定时任务执行失败：${title}`,
      };
    case 'needs_user':
      return {
        level: 'info' as const,
        message: `定时任务需要继续处理：${title}`,
      };
    default:
      return null;
  }
}
