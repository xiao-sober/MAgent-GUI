import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Ban, Clock3, Loader2, RefreshCcw } from 'lucide-react';

import { useScheduledTasks } from '@renderer/hooks/useScheduledTasks';
import { Badge } from '@renderer/components/ui/badge';
import { Button } from '@renderer/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@renderer/components/ui/card';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { cn } from '@renderer/utils';
import {
  formatScheduledTaskTime,
  getScheduledTaskStatusLabel,
  getScheduledTaskStatusVariant,
} from '@renderer/utils/scheduledTasks';

const DEFAULT_VISIBLE_ITEMS = 6;

export default function ScheduledTasksPanel({
  sessionId,
  className,
}: {
  sessionId: string;
  className?: string;
}) {
  const {
    tasks,
    loading,
    error,
    counts,
    activeTaskCount,
    lastUpdatedAt,
    refreshTasks,
    cancelTask,
  } = useScheduledTasks(sessionId);
  const [showAll, setShowAll] = useState(false);
  const [cancelingTaskId, setCancelingTaskId] = useState<string | null>(null);

  const visibleTasks = useMemo(() => {
    if (showAll) {
      return tasks;
    }
    return tasks.slice(0, DEFAULT_VISIBLE_ITEMS);
  }, [showAll, tasks]);

  const handleRefresh = async () => {
    await refreshTasks();
  };

  const handleCancel = async (taskId: string) => {
    setCancelingTaskId(taskId);
    const canceled = await cancelTask(taskId);
    setCancelingTaskId(null);

    if (canceled) {
      toast.success('已取消定时任务');
      return;
    }

    toast.error('取消失败，任务可能已经开始执行');
  };

  return (
    <Card
      className={cn('flex h-full min-h-0 flex-col overflow-hidden', className)}
    >
      <CardHeader className="border-b border-border/60">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock3 className="h-4 w-4" />
              定时任务
            </CardTitle>
            <CardDescription className="mt-1">
              当前会话的延时任务会保存在主进程里，应用重启后也会恢复。
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="size-8 shrink-0"
            onClick={handleRefresh}
            disabled={loading}
          >
            <RefreshCcw className={cn('h-4 w-4', loading && 'animate-spin')} />
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Badge variant="outline">待执行 {counts.pending}</Badge>
          <Badge variant="default">执行中 {counts.running}</Badge>
          <Badge variant="default">待处理 {counts.needs_user}</Badge>
          <Badge variant="secondary">已完成 {counts.completed}</Badge>
          <span className="ml-auto text-xs text-muted-foreground">
            活跃任务 {activeTaskCount}
            {lastUpdatedAt
              ? ` · 更新于 ${formatScheduledTaskTime(lastUpdatedAt)}`
              : ''}
          </span>
        </div>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 p-0">
        {loading && !tasks.length ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在加载定时任务...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
            {error.message}
          </div>
        ) : !tasks.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <Clock3 className="h-5 w-5" />
            <div>当前会话还没有定时任务。</div>
            <div className="text-xs">例如：一分钟后帮我打开浏览器。</div>
          </div>
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            <ScrollArea className="h-full min-h-0">
              <div className="space-y-3 p-4">
                {visibleTasks.map((task) => {
                  const isCanceling = cancelingTaskId === task.id;

                  return (
                    <div
                      key={task.id}
                      className="rounded-xl border border-border/60 bg-background/60 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={getScheduledTaskStatusVariant(
                                task.status,
                              )}
                            >
                              {getScheduledTaskStatusLabel(task.status)}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              计划执行：
                              {formatScheduledTaskTime(task.executeAtMs)}
                            </span>
                          </div>

                          <div className="mt-3 whitespace-pre-wrap break-all text-sm font-medium leading-6 text-foreground">
                            {task.originalInstruction}
                          </div>

                          {task.taskInstruction !== task.originalInstruction ? (
                            <div className="mt-2 text-xs leading-5 text-muted-foreground">
                              实际执行：{task.taskInstruction}
                            </div>
                          ) : null}

                          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span>
                              创建于：
                              {formatScheduledTaskTime(task.createdAtMs)}
                            </span>
                            {task.startedAtMs ? (
                              <span>
                                开始于：
                                {formatScheduledTaskTime(task.startedAtMs)}
                              </span>
                            ) : null}
                            {task.finishedAtMs ? (
                              <span>
                                完成于：
                                {formatScheduledTaskTime(task.finishedAtMs)}
                              </span>
                            ) : null}
                          </div>

                          {task.lastError ? (
                            <div className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs leading-5 text-destructive">
                              {task.lastError}
                            </div>
                          ) : null}
                        </div>

                        {task.status === 'pending' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="shrink-0 text-muted-foreground hover:text-foreground"
                            onClick={() => handleCancel(task.id)}
                            disabled={isCanceling}
                          >
                            {isCanceling ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Ban className="h-4 w-4" />
                            )}
                            取消
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>

            {tasks.length > DEFAULT_VISIBLE_ITEMS ? (
              <div className="border-t border-border/60 px-4 py-3">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll ? '收起较早任务' : `查看全部任务（${tasks.length}）`}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
