/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Database, FolderOpen, RefreshCcw, Wrench } from 'lucide-react';

import { Operator } from '@main/store/types';
import { api } from '@renderer/api';
import { NavDialog } from '@renderer/components/AlertDialog/navDialog';
import { DragArea } from '@renderer/components/Common/drag';
import KnowledgeBaseReplayPanel from '@renderer/components/kb/KnowledgeBaseReplayPanel';
import { Button } from '@renderer/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@renderer/components/ui/card';
import { Input } from '@renderer/components/ui/input';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { useStore } from '@renderer/hooks/useStore';
import { cn } from '@renderer/utils';
import { StatusEnum } from '@ui-tars/shared/types';

type KbStatusResp = Awaited<ReturnType<typeof api.kbGetStatus>>;
type KbSearchResp = Awaited<ReturnType<typeof api.kbSearch>>;
type KbSearchItem = KbSearchResp extends { results: (infer T)[] } ? T : never;
type KbReplayRun = Awaited<ReturnType<typeof api.recordsGetKnowledgeBaseRun>>;

const noDragStyle = {
  ['-webkit-app-region']: 'no-drag',
} as CSSProperties;

function formatMs(ms: number | null | undefined) {
  if (!ms) return '';
  return new Date(ms).toLocaleString();
}

export default function KnowledgeBasePage() {
  const navigate = useNavigate();
  const appStatus = useStore((state) => state.status);
  const [status, setStatus] = useState<KbStatusResp | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const [queryText, setQueryText] = useState('');
  const [queryImageDataUri, setQueryImageDataUri] = useState<string | null>(null);
  const [queryImageName, setQueryImageName] = useState('');
  const [topK, setTopK] = useState(10);

  const [searchLoading, setSearchLoading] = useState(false);
  const [results, setResults] = useState<KbSearchItem[]>([]);
  const [selectedResult, setSelectedResult] = useState<KbSearchItem | null>(null);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [runCache, setRunCache] = useState<Record<string, KbReplayRun | null>>({});
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [isNavDialogOpen, setNavDialogOpen] = useState(false);

  const [imageCache, setImageCache] = useState<Record<string, string>>({});
  const loadingPreviewsRef = useRef<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const resp = await api.kbGetStatus();
      setStatus(resp);
    } catch (error) {
      console.error('kbGetStatus failed', error);
      toast.error('加载知识库状态失败');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const kbRoot = status?.kb?.rootDir;
  const docsCount = (status as any)?.python?.index?.docs_count as number | undefined;
  const kbError = status?.kb?.lastError as string | undefined;
  const pyError = status?.kb?.python?.lastError as string | undefined;

  const handleRevealRoot = useCallback(async () => {
    try {
      await api.kbRevealRoot();
    } catch (error) {
      console.error('kbRevealRoot failed', error);
      toast.error('打开知识库目录失败');
    }
  }, []);

  const handleRebuild = useCallback(async () => {
    const id = toast.loading('正在重建知识库索引...');
    try {
      await api.kbRebuildIndex();
      toast.success('知识库索引重建完成', { id });
      await refreshStatus();
    } catch (error) {
      console.error('kbRebuildIndex failed', error);
      toast.error('知识库索引重建失败', { id });
    }
  }, [refreshStatus]);

  const handlePickImage = useCallback(async (file: File | null) => {
    if (!file) {
      setQueryImageDataUri(null);
      setQueryImageName('');
      return;
    }

    setQueryImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : null;
      setQueryImageDataUri(value);
    };
    reader.onerror = () => {
      toast.error('读取图片失败');
    };
    reader.readAsDataURL(file);
  }, []);

  const handleClearQueryImage = useCallback(() => {
    setQueryImageDataUri(null);
    setQueryImageName('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleTriggerImagePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const loadPreview = useCallback(
    async (relPath: string) => {
      if (!relPath) return;
      if (imageCache[relPath]) return;
      if (loadingPreviewsRef.current.has(relPath)) return;
      loadingPreviewsRef.current.add(relPath);

      try {
        const { base64, mime } = await api.kbReadArtifactBase64({ relPath });
        const dataUri = `data:${mime};base64,${base64}`;
        setImageCache((prev) => ({ ...prev, [relPath]: dataUri }));
      } catch (error) {
        console.error('kbReadArtifactBase64 failed', error);
      } finally {
        loadingPreviewsRef.current.delete(relPath);
      }
    },
    [imageCache],
  );

  useEffect(() => {
    results.forEach((result: any) => {
      const relPath = result.som_rel_path || result.before_image_rel_path || '';
      if (relPath) {
        void loadPreview(relPath);
      }
    });
  }, [results, loadPreview]);

  useEffect(() => {
    if (!selectedRunId) {
      setReplayLoading(false);
      setReplayError(null);
      return;
    }

    if (Object.prototype.hasOwnProperty.call(runCache, selectedRunId)) {
      setReplayLoading(false);
      return;
    }

    let cancelled = false;

    setReplayLoading(true);
    setReplayError(null);

    void api
      .recordsGetKnowledgeBaseRun({ runId: selectedRunId })
      .then((run) => {
        if (cancelled) return;
        setRunCache((prev) => ({ ...prev, [selectedRunId]: run ?? null }));
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('recordsGetKnowledgeBaseRun failed', error);
        setReplayError(
          error instanceof Error ? error.message : 'Failed to load replay data',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setReplayLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRunId, runCache]);

  const handleSelectResult = useCallback((result: KbSearchItem | null) => {
    setSelectedResult(result);
    setReplayError(null);
    setSelectedRunId(result ? String((result as any)?.run_id ?? '') : '');
  }, []);

  const handleSearch = useCallback(async () => {
    setSearchLoading(true);
    try {
      const resp = await api.kbSearch({
        text: queryText,
        imageBase64: queryImageDataUri || undefined,
        topK,
      });
      const nextResults = ((resp as any)?.results || []) as KbSearchItem[];
      setResults(nextResults);

      const firstResult = nextResults[0] || null;
      handleSelectResult(firstResult);
    } catch (error) {
      console.error('kbSearch failed', error);
      toast.error('检索失败，请检查 DashScope 与 Python 环境配置。');
    } finally {
      setSearchLoading(false);
    }
  }, [handleSelectResult, queryImageDataUri, queryText, topK]);

  const selectedRun = selectedRunId
    ? (runCache[selectedRunId] ?? null)
    : null;
  const needsConfirm =
    appStatus === StatusEnum.RUNNING ||
    appStatus === StatusEnum.CALL_USER ||
    appStatus === StatusEnum.PAUSE;

  const navigateToSession = useCallback(async () => {
    if (!selectedRun) return;

    const operator =
      selectedRun.operator === Operator.LocalBrowser
        ? Operator.LocalBrowser
        : Operator.LocalComputer;

    await navigate('/local', {
      state: {
        operator,
        sessionId: selectedRun.sessionId,
        from: 'history',
        focusRunId: selectedRun.runId,
        focusStepSeq: Number(selectedResult?.step_seq ?? 0) || undefined,
      },
    });
  }, [navigate, selectedResult, selectedRun]);

  const handleOpenSession = useCallback(async () => {
    if (!selectedRun) return;

    if (needsConfirm) {
      setNavDialogOpen(true);
      return;
    }

    await navigateToSession();
  }, [navigateToSession, needsConfirm, selectedRun]);

  const handleConfirmNavigation = useCallback(async () => {
    await api.stopRun();
    await api.clearHistory();
    await navigateToSession();
    setNavDialogOpen(false);
  }, [navigateToSession]);

  const handleCancelNavigation = useCallback(() => {
    setNavDialogOpen(false);
  }, []);

  const headerSummary = useMemo(() => {
    const pendingWrites = status?.kb?.pendingWrites ?? 0;
    const pendingIngests = status?.kb?.pendingIngests ?? 0;
    return `文档=${docsCount ?? '-'}  待写入=${pendingWrites}  待入库=${pendingIngests}`;
  }, [docsCount, status]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <DragArea />

      <div className="draggable-area flex flex-wrap items-center gap-2 border-b border-border/60 bg-card/70 py-3 pl-5 pr-6 shadow-[0_6px_20px_rgba(20,43,78,0.08)] backdrop-blur">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5" />
          <div className="font-semibold">知识库</div>
        </div>
        <div className="ml-3 truncate text-xs text-muted-foreground">
          {headerSummary}
        </div>
        <div className="flex-1" />
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={noDragStyle}
          onClick={handleRevealRoot}
        >
          <FolderOpen className="h-4 w-4" />
          打开目录
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={noDragStyle}
          onClick={refreshStatus}
          disabled={statusLoading}
        >
          <RefreshCcw className="h-4 w-4" />
          刷新状态
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={noDragStyle}
          onClick={handleRebuild}
        >
          <Wrench className="h-4 w-4" />
          重建索引
        </Button>
      </div>

      <div className="flex flex-1 min-h-0 flex-col gap-6 overflow-y-auto p-6 xl:grid xl:grid-cols-[320px_minmax(340px,0.9fr)_minmax(460px,1.2fr)] xl:overflow-hidden">
        <Card className="flex min-h-[360px] max-h-[520px] flex-col overflow-hidden xl:h-full xl:max-h-none xl:min-h-0">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="text-base">检索</CardTitle>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 p-0">
            <ScrollArea className="h-full">
              <div className="flex flex-col gap-4 p-6">
                <div className="break-all text-xs text-muted-foreground">
                  根目录：{kbRoot || '-'}
                </div>
                {(kbError || pyError) && (
                  <div className="break-all whitespace-pre-wrap text-xs text-destructive">
                    {kbError ? `知识库：${kbError}` : ''}
                    {kbError && pyError ? '\n' : ''}
                    {pyError ? `Python 环境：${pyError}` : ''}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-sm font-medium">文本检索</div>
                  <Input
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="按任务、操作器或结果关键词检索"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-sm font-medium">返回条数</div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={topK}
                      onChange={(e) =>
                        setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 10)))
                      }
                    />
                    <div className="shrink-0 text-xs text-muted-foreground">条</div>
                  </div>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handlePickImage(e.target.files?.[0] || null)}
                />

                <div className="space-y-2">
                  <div className="text-sm font-medium">图片检索</div>
                  <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                    <div className="flex flex-col gap-3">
                      <div className="min-w-0 text-xs text-muted-foreground">
                        <div className="truncate">
                          {queryImageName || '未选择图片文件'}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          style={noDragStyle}
                          onClick={handleTriggerImagePicker}
                        >
                          选择图片
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          style={noDragStyle}
                          onClick={handleClearQueryImage}
                          disabled={!queryImageDataUri && !queryImageName}
                        >
                          清除图片
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

                {queryImageDataUri ? (
                  <img
                    src={queryImageDataUri}
                    className="max-h-[220px] w-full rounded-md border border-border/60 object-contain"
                  />
                ) : null}

                <Button
                  onClick={handleSearch}
                  disabled={searchLoading}
                  style={noDragStyle}
                  className="w-full"
                >
                  {searchLoading ? '检索中...' : '开始检索'}
                </Button>
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        <Card className="flex min-h-[320px] max-h-[520px] flex-col overflow-hidden xl:h-full xl:max-h-none xl:min-h-0">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="text-base">检索结果</CardTitle>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 p-0">
            <ScrollArea className="h-full">
              {!results.length ? (
                <div className="p-6 text-sm text-muted-foreground">
                  暂无结果。请先运行任务，或先重建知识库索引。
                </div>
              ) : (
                <div className="flex flex-col gap-3 p-6">
                  {results.map((result: any) => {
                    const relPath =
                      result.som_rel_path || result.before_image_rel_path || '';
                    const preview = relPath ? imageCache[relPath] : null;
                    const isSelected =
                      !!selectedResult &&
                      selectedResult.doc_id === result.doc_id;

                    return (
                      <button
                        key={result.doc_id}
                        type="button"
                        className="block w-full text-left"
                        onClick={() => handleSelectResult(result)}
                      >
                        <Card
                          className={cn(
                            'w-full overflow-hidden border-border/60 transition-colors hover:border-primary/50 hover:bg-primary/5',
                            isSelected && 'border-primary/60 bg-primary/5',
                          )}
                        >
                          <CardContent className="p-4">
                            <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[128px_minmax(0,1fr)] 2xl:grid-cols-[144px_minmax(0,1fr)]">
                              <div className="w-full overflow-hidden">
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

                              <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden">
                                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                                  <div
                                    className="min-w-0 flex-1 break-all text-sm font-medium"
                                    title={result.instruction_text || result.doc_id}
                                  >
                                    {result.instruction_text || result.doc_id}
                                  </div>
                                  <div className="shrink-0 text-xs text-muted-foreground">
                                    相似度 {(Number(result.score) || 0).toFixed(3)}
                                  </div>
                                </div>
                                <div className="break-all text-xs text-muted-foreground">
                                  {formatMs(result.run_started_at_ms)} · 步骤{' '}
                                  {result.step_seq ?? '-'}
                                </div>
                                {!!result.assistant_summary && (
                                  <div
                                    className="line-clamp-3 break-all text-sm text-foreground/90"
                                    title={result.assistant_summary}
                                  >
                                    {result.assistant_summary}
                                  </div>
                                )}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      </button>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>

        <KnowledgeBaseReplayPanel
          run={selectedRun}
          selectedResult={selectedResult}
          loading={replayLoading}
          error={replayError}
          onOpenSession={selectedRun ? handleOpenSession : undefined}
        />
      </div>
      <NavDialog
        open={isNavDialogOpen}
        onOpenChange={handleCancelNavigation}
        onConfirm={handleConfirmNavigation}
      />
    </div>
  );
}
