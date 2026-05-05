/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Database, FolderOpen, RefreshCcw, Wrench } from 'lucide-react';

import { Operator } from '@main/store/types';
import { api } from '@renderer/api';
import { DragArea } from '@renderer/components/Common/drag';
import KnowledgeBaseAnswerPanel from '@renderer/components/kb/KnowledgeBaseAnswerPanel';
import KnowledgeBaseReplayPanel, {
  type KnowledgeBaseReplaySelection,
} from '@renderer/components/kb/KnowledgeBaseReplayPanel';
import { Button } from '@renderer/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@renderer/components/ui/card';
import { Input } from '@renderer/components/ui/input';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs';
import { Textarea } from '@renderer/components/ui/textarea';
import { cn } from '@renderer/utils';

type KbStatusResp = Awaited<ReturnType<typeof api.kbGetStatus>>;
type KbSearchResp = Awaited<ReturnType<typeof api.kbSearch>>;
type KbSearchItem = KbSearchResp extends { results: (infer T)[] } ? T : never;
type KbAskResp = Awaited<ReturnType<typeof api.kbAsk>>;
type KbQaCitation = KbAskResp extends { citations: (infer T)[] } ? T : never;
type KbReplayRun = Awaited<ReturnType<typeof api.recordsGetKnowledgeBaseRun>>;
type KbTabValue = 'search' | 'ask';
type KbResultLike = (KbSearchItem | KbQaCitation) &
  KnowledgeBaseReplaySelection & {
    doc_type?: string | null;
    run_id?: string;
    step_seq_start?: number | null;
    step_seq_end?: number | null;
    before_image_rel_path?: string | null;
    som_rel_path?: string | null;
  };

const noDragStyle = {
  ['-webkit-app-region']: 'no-drag',
} as CSSProperties;

function formatMs(ms: number | null | undefined) {
  if (!ms) return '';
  return new Date(ms).toLocaleString();
}

function getPreviewRelPath(result: Partial<KbResultLike> | null | undefined) {
  return result?.som_rel_path || result?.before_image_rel_path || '';
}

function getDocTypeLabel(docType: string | null | undefined) {
  return docType === 'chunk' ? '语义块' : '步骤';
}

function formatStepRange(result: Partial<KbResultLike> | null | undefined) {
  const stepSeq = Number(result?.step_seq ?? 0) || null;
  const stepSeqStart = Number(result?.step_seq_start ?? 0) || stepSeq;
  const stepSeqEnd = Number(result?.step_seq_end ?? 0) || stepSeqStart;

  if (stepSeqStart && stepSeqEnd && stepSeqEnd > stepSeqStart) {
    return `步骤 ${stepSeqStart}-${stepSeqEnd}`;
  }
  if (stepSeq) {
    return `步骤 ${stepSeq}`;
  }
  return '';
}

function readFileAsDataUri(file: File) {
  return new Promise<string | null>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.onerror = () => {
      reject(new Error('Failed to read image file.'));
    };
    reader.readAsDataURL(file);
  });
}

export default function KnowledgeBasePage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<KbTabValue>('search');

  const [status, setStatus] = useState<KbStatusResp | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const [searchText, setSearchText] = useState('');
  const [searchImageDataUri, setSearchImageDataUri] = useState<string | null>(
    null,
  );
  const [searchImageName, setSearchImageName] = useState('');
  const [searchTopK, setSearchTopK] = useState(10);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<KbSearchItem[]>([]);
  const [selectedSearchResult, setSelectedSearchResult] =
    useState<KbSearchItem | null>(null);

  const [askQuestion, setAskQuestion] = useState('');
  const [askImageDataUri, setAskImageDataUri] = useState<string | null>(null);
  const [askImageName, setAskImageName] = useState('');
  const [askTopK, setAskTopK] = useState(6);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askAnswer, setAskAnswer] = useState<KbAskResp | null>(null);
  const [selectedCitation, setSelectedCitation] =
    useState<KbQaCitation | null>(null);

  const [runCache, setRunCache] = useState<Record<string, KbReplayRun | null>>(
    {},
  );
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);

  const [imageCache, setImageCache] = useState<Record<string, string>>({});
  const loadingPreviewsRef = useRef<Set<string>>(new Set());
  const searchFileInputRef = useRef<HTMLInputElement | null>(null);
  const askFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSelectedResult = useMemo<KbResultLike | null>(
    () =>
      (activeTab === 'ask'
        ? selectedCitation
        : selectedSearchResult) as KbResultLike | null,
    [activeTab, selectedCitation, selectedSearchResult],
  );
  const activeSelectedRunId = String(activeSelectedResult?.run_id || '');
  const selectedRun = activeSelectedRunId
    ? (runCache[activeSelectedRunId] ?? null)
    : null;

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const response = await api.kbGetStatus();
      setStatus(response);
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
  const docsCount = (status as { python?: { index?: { docs_count?: number } } })
    ?.python?.index?.docs_count as number | undefined;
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
    const toastId = toast.loading('正在重建知识库索引...');
    try {
      await api.kbRebuildIndex();
      toast.success('知识库索引重建完成', { id: toastId });
      await refreshStatus();
    } catch (error) {
      console.error('kbRebuildIndex failed', error);
      toast.error('知识库索引重建失败', { id: toastId });
    }
  }, [refreshStatus]);

  const handlePickSearchImage = useCallback(async (file: File | null) => {
    if (!file) {
      setSearchImageDataUri(null);
      setSearchImageName('');
      return;
    }

    try {
      setSearchImageName(file.name);
      const dataUri = await readFileAsDataUri(file);
      setSearchImageDataUri(dataUri);
    } catch (error) {
      console.error('read search image failed', error);
      toast.error('读取搜索图片失败');
    }
  }, []);

  const handlePickAskImage = useCallback(async (file: File | null) => {
    if (!file) {
      setAskImageDataUri(null);
      setAskImageName('');
      return;
    }

    try {
      setAskImageName(file.name);
      const dataUri = await readFileAsDataUri(file);
      setAskImageDataUri(dataUri);
    } catch (error) {
      console.error('read ask image failed', error);
      toast.error('读取问答图片失败');
    }
  }, []);

  const handleClearSearchImage = useCallback(() => {
    setSearchImageDataUri(null);
    setSearchImageName('');
    if (searchFileInputRef.current) {
      searchFileInputRef.current.value = '';
    }
  }, []);

  const handleClearAskImage = useCallback(() => {
    setAskImageDataUri(null);
    setAskImageName('');
    if (askFileInputRef.current) {
      askFileInputRef.current.value = '';
    }
  }, []);

  const loadPreview = useCallback(
    async (relPath: string) => {
      if (!relPath || imageCache[relPath]) return;
      if (loadingPreviewsRef.current.has(relPath)) return;

      loadingPreviewsRef.current.add(relPath);
      try {
        const { base64, mime } = await api.kbReadArtifactBase64({ relPath });
        setImageCache((prev) => ({
          ...prev,
          [relPath]: `data:${mime};base64,${base64}`,
        }));
      } catch (error) {
        console.error('kbReadArtifactBase64 failed', error);
      } finally {
        loadingPreviewsRef.current.delete(relPath);
      }
    },
    [imageCache],
  );

  useEffect(() => {
    const previewTargets = [
      ...searchResults,
      ...(askAnswer?.citations || []),
    ] as KbResultLike[];

    previewTargets.forEach((result) => {
      const relPath = getPreviewRelPath(result);
      if (relPath) {
        void loadPreview(relPath);
      }
    });
  }, [askAnswer?.citations, loadPreview, searchResults]);

  useEffect(() => {
    if (!activeSelectedRunId) {
      setReplayLoading(false);
      setReplayError(null);
      return;
    }

    if (Object.prototype.hasOwnProperty.call(runCache, activeSelectedRunId)) {
      setReplayLoading(false);
      return;
    }

    let cancelled = false;
    setReplayLoading(true);
    setReplayError(null);

    void api
      .recordsGetKnowledgeBaseRun({ runId: activeSelectedRunId })
      .then((run) => {
        if (cancelled) return;
        setRunCache((prev) => ({ ...prev, [activeSelectedRunId]: run ?? null }));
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
  }, [activeSelectedRunId, runCache]);

  const handleSelectSearchResult = useCallback((result: KbSearchItem | null) => {
    setSelectedSearchResult(result);
    setReplayError(null);
  }, []);

  const handleSelectCitation = useCallback((citation: KbQaCitation | null) => {
    setSelectedCitation(citation);
    setReplayError(null);
  }, []);

  const handleSearch = useCallback(async () => {
    setSearchLoading(true);
    try {
      const response = await api.kbSearch({
        text: searchText,
        imageBase64: searchImageDataUri || undefined,
        topK: searchTopK,
        docTypes: ['chunk'],
        fallbackToStep: true,
      });
      const nextResults = ((response as { results?: KbSearchItem[] })?.results ||
        []) as KbSearchItem[];
      setSearchResults(nextResults);
      handleSelectSearchResult(nextResults[0] || null);
    } catch (error) {
      console.error('kbSearch failed', error);
      toast.error('检索失败，请检查 DashScope 与 Python 环境配置。');
    } finally {
      setSearchLoading(false);
    }
  }, [handleSelectSearchResult, searchImageDataUri, searchText, searchTopK]);

  const handleAsk = useCallback(async () => {
    if (!askQuestion.trim() && !askImageDataUri) {
      toast.warning('请输入问题或上传一张图片后再提问。');
      return;
    }

    setAskLoading(true);
    setAskError(null);

    try {
      const response = await api.kbAsk({
        question: askQuestion,
        imageBase64: askImageDataUri || undefined,
        topK: askTopK,
      });

      setAskAnswer(response);
      handleSelectCitation((response.citations || [])[0] || null);
    } catch (error) {
      console.error('kbAsk failed', error);
      const message =
        error instanceof Error ? error.message : '知识库问答失败';
      setAskError(message);
      toast.error(message);
    } finally {
      setAskLoading(false);
    }
  }, [askImageDataUri, askQuestion, askTopK, handleSelectCitation]);

  const navigateToSession = useCallback(async () => {
    if (!selectedRun || !activeSelectedResult) return;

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
        focusStepSeq: Number(activeSelectedResult.step_seq ?? 0) || undefined,
      },
    });
  }, [activeSelectedResult, navigate, selectedRun]);

  const handleOpenSession = useCallback(async () => {
    if (!selectedRun) return;
    await navigateToSession();
  }, [navigateToSession, selectedRun]);

  const headerSummary = useMemo(() => {
    const pendingWrites = status?.kb?.pendingWrites ?? 0;
    const pendingIngests = status?.kb?.pendingIngests ?? 0;
    return `文档=${docsCount ?? '-'}  待写入=${pendingWrites}  待入库=${pendingIngests}`;
  }, [docsCount, status]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <DragArea />

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as KbTabValue)}
        className="flex min-h-0 flex-1 gap-0"
      >
        <div className="draggable-area flex flex-wrap items-center gap-3 border-b border-border/60 bg-card/70 py-3 pl-5 pr-6 shadow-[0_6px_20px_rgba(20,43,78,0.08)] backdrop-blur">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5" />
            <div className="font-semibold">知识库</div>
          </div>

          <div className="ml-1 truncate text-xs text-muted-foreground">
            {headerSummary}
          </div>

          <TabsList style={noDragStyle}>
            <TabsTrigger value="search">检索</TabsTrigger>
            <TabsTrigger value="ask">问答</TabsTrigger>
          </TabsList>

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

        <TabsContent value="search" className="mt-0 min-h-0 flex-1">
          <div className="flex h-full min-h-0 flex-col gap-6 overflow-y-auto p-6 xl:grid xl:grid-cols-[320px_minmax(340px,0.9fr)_minmax(460px,1.2fr)] xl:overflow-hidden">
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
                        value={searchText}
                        onChange={(event) => setSearchText(event.target.value)}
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
                          value={searchTopK}
                          onChange={(event) =>
                            setSearchTopK(
                              Math.max(
                                1,
                                Math.min(50, Number(event.target.value) || 10),
                              ),
                            )
                          }
                        />
                        <div className="shrink-0 text-xs text-muted-foreground">
                          条
                        </div>
                      </div>
                    </div>

                    <input
                      ref={searchFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) =>
                        void handlePickSearchImage(event.target.files?.[0] || null)
                      }
                    />

                    <div className="space-y-2">
                      <div className="text-sm font-medium">图片检索</div>
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                        <div className="flex flex-col gap-3">
                          <div className="min-w-0 text-xs text-muted-foreground">
                            <div className="truncate">
                              {searchImageName || '未选择图片文件'}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              style={noDragStyle}
                              onClick={() => searchFileInputRef.current?.click()}
                            >
                              选择图片
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              style={noDragStyle}
                              onClick={handleClearSearchImage}
                              disabled={!searchImageDataUri && !searchImageName}
                            >
                              清除图片
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {searchImageDataUri ? (
                      <img
                        src={searchImageDataUri}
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
                  {!searchResults.length ? (
                    <div className="p-6 text-sm text-muted-foreground">
                      暂无结果。请先运行任务，或先重建知识库索引。
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3 p-6">
                      {searchResults.map((result) => {
                        const relPath = getPreviewRelPath(result as KbResultLike);
                        const preview = relPath ? imageCache[relPath] : null;
                        const isSelected =
                          !!selectedSearchResult &&
                          selectedSearchResult.doc_id === result.doc_id;

                        return (
                          <button
                            key={result.doc_id}
                            type="button"
                            className="block w-full text-left"
                            onClick={() => handleSelectSearchResult(result)}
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
                                        title={
                                          result.instruction_text || result.doc_id
                                        }
                                      >
                                        {result.instruction_text || result.doc_id}
                                      </div>
                                      <div className="shrink-0 text-xs text-muted-foreground">
                                        相似度 {(Number(result.score) || 0).toFixed(3)}
                                      </div>
                                    </div>
                                    <div className="break-all text-xs text-muted-foreground">
                                      <span>{formatMs(result.run_started_at_ms)}</span>
                                      <span className="mx-2">·</span>
                                      <span>{getDocTypeLabel(result.doc_type)}</span>
                                      {formatStepRange(result as KbResultLike) ? (
                                        <>
                                          <span className="mx-2">·</span>
                                          <span>{formatStepRange(result as KbResultLike)}</span>
                                        </>
                                      ) : null}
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
              selectedResult={activeSelectedResult}
              loading={replayLoading}
              error={replayError}
              onOpenSession={selectedRun ? handleOpenSession : undefined}
            />
          </div>
        </TabsContent>

        <TabsContent value="ask" className="mt-0 min-h-0 flex-1">
          <div className="flex h-full min-h-0 flex-col gap-6 overflow-y-auto p-6 xl:grid xl:grid-cols-[320px_minmax(340px,0.9fr)_minmax(460px,1.2fr)] xl:overflow-hidden">
            <Card className="flex min-h-[360px] max-h-[520px] flex-col overflow-hidden xl:h-full xl:max-h-none xl:min-h-0">
              <CardHeader className="border-b border-border/60">
                <CardTitle className="text-base">问答</CardTitle>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 p-0">
                <ScrollArea className="h-full">
                  <div className="flex flex-col gap-4 p-6">
                    <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-xs leading-5 text-muted-foreground">
                      基于知识库中已索引的历史语义片段与步骤回答问题。系统会先按语义块检索证据，再生成结构化回答，并可在右侧回放引用证据。
                    </div>

                    <div className="space-y-2">
                      <div className="text-sm font-medium">问题</div>
                      <Textarea
                        value={askQuestion}
                        onChange={(event) => setAskQuestion(event.target.value)}
                        placeholder="例如：这个流程里最可能的失败原因是什么？如果我要复现这个操作，下一步应该点哪里？"
                        className="min-h-[140px] resize-none"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="text-sm font-medium">检索证据条数</div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={12}
                          value={askTopK}
                          onChange={(event) =>
                            setAskTopK(
                              Math.max(
                                1,
                                Math.min(12, Number(event.target.value) || 6),
                              ),
                            )
                          }
                        />
                        <div className="shrink-0 text-xs text-muted-foreground">
                          条
                        </div>
                      </div>
                    </div>

                    <input
                      ref={askFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) =>
                        void handlePickAskImage(event.target.files?.[0] || null)
                      }
                    />

                    <div className="space-y-2">
                      <div className="text-sm font-medium">辅助图片</div>
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
                        <div className="flex flex-col gap-3">
                          <div className="min-w-0 text-xs text-muted-foreground">
                            <div className="truncate">
                              {askImageName || '未选择图片文件'}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              style={noDragStyle}
                              onClick={() => askFileInputRef.current?.click()}
                            >
                              选择图片
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              style={noDragStyle}
                              onClick={handleClearAskImage}
                              disabled={!askImageDataUri && !askImageName}
                            >
                              清除图片
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {askImageDataUri ? (
                      <img
                        src={askImageDataUri}
                        className="max-h-[220px] w-full rounded-md border border-border/60 object-contain"
                      />
                    ) : null}

                    <Button
                      onClick={handleAsk}
                      disabled={askLoading}
                      style={noDragStyle}
                      className="w-full"
                    >
                      {askLoading ? '生成回答中...' : '开始问答'}
                    </Button>
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>

            <KnowledgeBaseAnswerPanel
              answer={askAnswer}
              loading={askLoading}
              error={askError}
              selectedCitation={selectedCitation}
              onSelectCitation={(citation) => handleSelectCitation(citation)}
              imageCache={imageCache}
            />

            <KnowledgeBaseReplayPanel
              run={selectedRun}
              selectedResult={activeSelectedResult}
              loading={replayLoading}
              error={replayError}
              onOpenSession={selectedRun ? handleOpenSession : undefined}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
