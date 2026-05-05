import { Loader2 } from 'lucide-react';

import { api } from '@renderer/api';
import { Markdown } from '@renderer/components/markdown';
import { Badge } from '@renderer/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@renderer/components/ui/card';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { cn } from '@renderer/utils';

type KbAskResp = Awaited<ReturnType<typeof api.kbAsk>>;
type KbQaCitation = KbAskResp extends { citations: (infer T)[] } ? T : never;
type KbQaCitationWithMeta = KbQaCitation & {
  doc_type?: string | null;
  step_seq_start?: number | null;
  step_seq_end?: number | null;
  context_text?: string | null;
};

function formatMs(ms: number | null | undefined) {
  if (!ms) return '-';
  return new Date(ms).toLocaleString();
}

function getPreviewRelPath(citation: KbQaCitation) {
  return citation.som_rel_path || citation.before_image_rel_path || '';
}

function getDocTypeLabel(docType: string | null | undefined) {
  return docType === 'chunk' ? '语义块' : '步骤';
}

function formatStepRange(citation: KbQaCitationWithMeta) {
  const stepSeq = Number(citation.step_seq ?? 0) || null;
  const stepSeqStart = Number(citation.step_seq_start ?? 0) || stepSeq;
  const stepSeqEnd = Number(citation.step_seq_end ?? 0) || stepSeqStart;

  if (stepSeqStart && stepSeqEnd && stepSeqEnd > stepSeqStart) {
    return `步骤 ${stepSeqStart}-${stepSeqEnd}`;
  }
  if (stepSeq) {
    return `步骤 ${stepSeq}`;
  }
  return '';
}

type Props = {
  answer: KbAskResp | null;
  loading: boolean;
  error: string | null;
  selectedCitation: KbQaCitation | null;
  onSelectCitation: (citation: KbQaCitation) => void;
  imageCache: Record<string, string>;
};

export function KnowledgeBaseAnswerPanel({
  answer,
  loading,
  error,
  selectedCitation,
  onSelectCitation,
  imageCache,
}: Props) {
  return (
    <Card className="flex min-h-[320px] max-h-[520px] flex-col overflow-hidden xl:h-full xl:max-h-none xl:min-h-0">
      <CardHeader className="border-b border-border/60">
        <CardTitle className="text-base">知识库问答</CardTitle>
        <CardDescription className="break-all">
          {answer?.question || '输入问题后，系统会基于知识库检索证据并生成结构化回答。'}
        </CardDescription>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 p-0">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在生成知识库回答...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-destructive">
            {error}
          </div>
        ) : !answer ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            这里会显示基于知识库证据生成的回答，以及可回放的引用证据。
          </div>
        ) : (
          <ScrollArea className="h-full">
            <div className="flex flex-col gap-5 p-6">
              {answer.warnings.length ? (
                <div className="space-y-2">
                  <div className="text-sm font-medium">注意事项</div>
                  <div className="flex flex-wrap gap-2">
                    {answer.warnings.map((warning, index) => (
                      <Badge
                        key={`${warning}-${index}`}
                        variant="outline"
                        className="max-w-full break-all whitespace-normal py-1 leading-5"
                      >
                        {warning}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="rounded-xl border border-border/60 bg-background/70 p-5">
                <Markdown>{answer.answer_markdown}</Markdown>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-medium">引用证据</div>
                  <div className="text-xs text-muted-foreground">
                    {answer.citations.length} 条
                  </div>
                </div>

                {!answer.citations.length ? (
                  <div className="rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
                    当前回答没有可回放的引用证据。
                  </div>
                ) : (
                  <div className="space-y-3">
                    {answer.citations.map((citation) => {
                      const citationMeta = citation as KbQaCitationWithMeta;
                      const previewRelPath = getPreviewRelPath(citation);
                      const preview = previewRelPath
                        ? imageCache[previewRelPath]
                        : null;
                      const isSelected =
                        !!selectedCitation &&
                        selectedCitation.doc_id === citation.doc_id;

                      return (
                        <button
                          key={citation.doc_id}
                          type="button"
                          className="block w-full text-left"
                          onClick={() => onSelectCitation(citation)}
                        >
                          <div
                            className={cn(
                              'rounded-xl border border-border/60 bg-card/80 p-4 transition-colors hover:border-primary/50 hover:bg-primary/5',
                              isSelected && 'border-primary/60 bg-primary/5',
                            )}
                          >
                            <div className="grid gap-4 lg:grid-cols-[112px_minmax(0,1fr)]">
                              <div className="overflow-hidden">
                                {preview ? (
                                  <img
                                    src={preview}
                                    className="aspect-video w-full rounded-md border border-border/60 object-cover"
                                  />
                                ) : (
                                  <div className="flex aspect-video w-full items-center justify-center rounded-md border border-border/60 bg-muted/40 text-xs text-muted-foreground">
                                    预览图
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 space-y-2">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1 break-all text-sm font-medium">
                                    [{citation.citation_id}] {citation.instruction_text || citation.doc_id}
                                  </div>
                                  <div className="shrink-0 text-xs text-muted-foreground">
                                    相似度 {(Number(citation.score) || 0).toFixed(3)}
                                  </div>
                                </div>

                                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                                  <Badge variant="outline">
                                    {getDocTypeLabel(citationMeta.doc_type)}
                                  </Badge>
                                  <span>时间 {formatMs(citation.run_started_at_ms)}</span>
                                  {formatStepRange(citationMeta) ? (
                                    <span>{formatStepRange(citationMeta)}</span>
                                  ) : null}
                                  {citation.run_status ? (
                                    <Badge variant="secondary">{citation.run_status}</Badge>
                                  ) : null}
                                </div>

                                {citation.assistant_summary ? (
                                  <div className="line-clamp-3 break-all text-sm text-foreground/90">
                                    {citation.assistant_summary}
                                  </div>
                                ) : null}

                                {citation.supporting_excerpt ? (
                                  <div className="rounded-lg border border-border/60 bg-background/70 p-3 text-xs leading-5 text-muted-foreground">
                                    {citation.supporting_excerpt}
                                  </div>
                                ) : null}

                                {citationMeta.context_text ? (
                                  <div className="text-xs leading-5 text-muted-foreground">
                                    前序上下文：{citationMeta.context_text}
                                  </div>
                                ) : null}

                                {citation.action_types.length ? (
                                  <div className="flex flex-wrap gap-2">
                                    {citation.action_types.map((actionType) => (
                                      <Badge
                                        key={`${citation.doc_id}-${actionType}`}
                                        variant="outline"
                                      >
                                        {actionType}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}

export default KnowledgeBaseAnswerPanel;
