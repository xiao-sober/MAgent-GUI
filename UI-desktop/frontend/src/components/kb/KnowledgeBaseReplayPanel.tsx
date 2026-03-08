import { useEffect, useMemo, useState } from 'react';

import type { ConversationWithSoM } from '@main/shared/types';
import { api } from '@renderer/api';
import ImageGallery from '@renderer/components/ImageGallery';
import ThoughtChain from '@renderer/components/ThoughtChain';
import {
  AssistantTextMessage,
  HumanTextMessage,
  ScreenshotMessage,
} from '@renderer/components/RunMessages/Messages';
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
import {
  findBestImageMessageIndex,
  findMatchedMessageIndex,
} from '@renderer/utils/replayFocus';
import { cn } from '@renderer/utils';
import { IMAGE_PLACEHOLDER } from '@ui-tars/shared/constants';
import { ArrowRight, Loader2 } from 'lucide-react';

type ReplayRun = NonNullable<
  Awaited<ReturnType<typeof api.recordsGetKnowledgeBaseRun>>
>;

export interface KnowledgeBaseReplaySelection {
  doc_id?: string;
  step_seq?: number | null;
  score?: number | null;
  instruction_text?: string;
  assistant_summary?: string;
}

function formatMs(ms: number | null | undefined) {
  if (!ms) return '-';
  return new Date(ms).toLocaleString();
}

function getFinishedContent(message: ConversationWithSoM) {
  return message.predictionParsed?.find(
    (step) =>
      step.action_type === 'finished' &&
      typeof step.action_inputs?.content === 'string' &&
      step.action_inputs.content.trim() !== '',
  )?.action_inputs?.content as string | undefined;
}

function getStatusVariant(status: string | null | undefined) {
  if (status === 'error') return 'destructive' as const;
  if (status === 'user_stopped') return 'secondary' as const;
  if (status === 'running') return 'outline' as const;
  return 'default' as const;
}

function getStatusLabel(status: string | null | undefined) {
  switch (status) {
    case 'error':
      return '失败';
    case 'user_stopped':
      return '用户终止';
    case 'running':
      return '进行中';
    case 'end':
      return '已完成';
    case 'init':
      return '初始化';
    case 'call_user':
      return '等待用户';
    case 'pause':
      return '已暂停';
    default:
      return status || '-';
  }
}

function getOperatorLabel(operator: string | null | undefined) {
  if (operator === 'Local Browser Operator') return '本地浏览器';
  if (operator === 'Local Computer Operator') return '本地电脑';
  return operator || '-';
}

type Props = {
  run: ReplayRun | null;
  selectedResult: KnowledgeBaseReplaySelection | null;
  loading: boolean;
  error: string | null;
  onOpenSession?: () => void;
};

export function KnowledgeBaseReplayPanel({
  run,
  selectedResult,
  loading,
  error,
  onOpenSession,
}: Props) {
  const matchedMessageIndex = useMemo(
    () =>
      run
        ? findMatchedMessageIndex(
            run.conversations,
            Number(selectedResult?.step_seq ?? 0),
          )
        : undefined,
    [run, selectedResult],
  );

  const defaultImageMessageIndex = useMemo(
    () =>
      run
        ? findBestImageMessageIndex(run.conversations, matchedMessageIndex)
        : undefined,
    [run, matchedMessageIndex],
  );

  const [selectedImageIndex, setSelectedImageIndex] = useState<number | undefined>(
    defaultImageMessageIndex,
  );

  useEffect(() => {
    setSelectedImageIndex(defaultImageMessageIndex);
  }, [defaultImageMessageIndex, run?.runId]);

  const detailsContent = run ? (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">会话</div>
          <div className="mt-1 break-all">{run.sessionId}</div>
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">运行</div>
          <div className="mt-1 break-all">
            #{run.runSeq} · {run.runId}
          </div>
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">开始时间</div>
          <div className="mt-1">{formatMs(run.startedAtMs)}</div>
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">结束时间</div>
          <div className="mt-1">{formatMs(run.endedAtMs)}</div>
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">操作器</div>
          <div className="mt-1 break-all">{getOperatorLabel(run.operator)}</div>
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <div className="font-medium text-foreground">命中步骤</div>
          <div className="mt-1">
            步骤 {selectedResult?.step_seq ?? '-'} · 相似度{' '}
            {(Number(selectedResult?.score) || 0).toFixed(3)}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border/60 p-3 text-sm">
        <div className="font-medium">命中摘要</div>
        <div className="mt-2 break-all text-muted-foreground">
          {selectedResult?.assistant_summary || '暂无摘要'}
        </div>
      </div>

      <div className="space-y-3">
        {run.conversations.map((message, idx) => {
          const isMatched = idx === matchedMessageIndex;

          if (message.from === 'human') {
            return (
              <div
                key={`${run.runId}-${idx}`}
                className={cn(
                  'rounded-xl border border-transparent px-3 py-2 transition-colors',
                  isMatched && 'border-primary/50 bg-primary/5',
                )}
              >
                {message.value === IMAGE_PLACEHOLDER ? (
                  <ScreenshotMessage onClick={() => setSelectedImageIndex(idx)} />
                ) : (
                  <HumanTextMessage text={message.value} />
                )}
              </div>
            );
          }

          const assistantText =
            getFinishedContent(message) ||
            (!message.predictionParsed?.length && message.value?.trim()
              ? message.value
              : '');

          return (
            <div
              key={`${run.runId}-${idx}`}
              className={cn(
                'rounded-xl border border-transparent px-3 py-2 transition-colors',
                isMatched && 'border-primary/50 bg-primary/5',
              )}
            >
              {message.predictionParsed?.length ? (
                <ThoughtChain
                  steps={message.predictionParsed}
                  hasSomImage={!!message.screenshotBase64WithElementMarker}
                  onClick={() => setSelectedImageIndex(idx)}
                />
              ) : null}

              {assistantText ? <AssistantTextMessage text={assistantText} /> : null}
            </div>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <Card className="flex min-h-[360px] max-h-[85vh] flex-col overflow-hidden xl:h-full xl:max-h-none xl:min-h-0">
      <CardHeader className="border-b border-border/60">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base">运行回放</CardTitle>
            <CardDescription className="mt-1 break-all">
              {run?.instructionText || selectedResult?.instruction_text || '请选择一条知识库结果'}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {run ? (
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenSession}
                disabled={!onOpenSession}
                className="gap-2"
              >
                <ArrowRight className="h-4 w-4" />
                打开会话
              </Button>
            ) : null}
            {run ? (
              <Badge variant={getStatusVariant(run.status)}>
                {getStatusLabel(run.status)}
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 overflow-hidden p-0">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在加载运行回放...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
            {error}
          </div>
        ) : !selectedResult ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            请选择一条检索结果查看对应运行详情。
          </div>
        ) : !run ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            当前命中结果在数据库记录中不存在。
          </div>
        ) : (
          <>
            <ScrollArea className="h-full min-h-0 2xl:hidden">
              <div className="space-y-0">
                {detailsContent}
                <div className="h-[560px] min-h-[480px] border-t border-border/60 p-4">
                  <ImageGallery
                    messages={run.conversations}
                    selectImgIndex={selectedImageIndex}
                  />
                </div>
              </div>
            </ScrollArea>

            <div className="hidden h-full min-h-0 2xl:grid 2xl:grid-cols-[minmax(0,1fr)_360px]">
              <ScrollArea className="h-full min-h-0 border-r border-border/60">
                {detailsContent}
              </ScrollArea>

              <div className="min-h-0 p-4">
                <ImageGallery
                  messages={run.conversations}
                  selectImgIndex={selectedImageIndex}
                />
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default KnowledgeBaseReplayPanel;
