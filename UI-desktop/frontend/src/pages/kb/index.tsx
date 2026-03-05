/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Database, FolderOpen, RefreshCcw, Wrench } from 'lucide-react';

import { api } from '@renderer/api';
import { Button } from '@renderer/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@renderer/components/ui/card';
import { Input } from '@renderer/components/ui/input';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { DragArea } from '@renderer/components/Common/drag';

type KbStatusResp = Awaited<ReturnType<typeof api.kbGetStatus>>;
type KbSearchResp = Awaited<ReturnType<typeof api.kbSearch>>;
type KbSearchItem = KbSearchResp extends { results: (infer T)[] } ? T : any;

function formatMs(ms: number | null | undefined) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleString();
}

export default function KnowledgeBasePage() {
  const [status, setStatus] = useState<KbStatusResp | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const [queryText, setQueryText] = useState('');
  const [queryImageDataUri, setQueryImageDataUri] = useState<string | null>(null);
  const [topK, setTopK] = useState(10);

  const [searchLoading, setSearchLoading] = useState(false);
  const [results, setResults] = useState<KbSearchItem[]>([]);

  const [imageCache, setImageCache] = useState<Record<string, string>>({});
  const loadingPreviewsRef = useRef<Set<string>>(new Set());

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const resp = await api.kbGetStatus();
      setStatus(resp);
    } catch (error) {
      console.error('kbGetStatus failed', error);
      toast.error('获取知识库状态失败');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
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
      toast.error('打开目录失败');
    }
  }, []);

  const handleRebuild = useCallback(async () => {
    const id = toast.loading('正在重建索引…');
    try {
      await api.kbRebuildIndex();
      toast.success('索引重建完成', { id });
      await refreshStatus();
    } catch (error) {
      console.error('kbRebuildIndex failed', error);
      toast.error('索引重建失败', { id });
    }
  }, [refreshStatus]);

  const handlePickImage = useCallback(async (file: File | null) => {
    if (!file) {
      setQueryImageDataUri(null);
      return;
    }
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

  const loadPreview = useCallback(async (relPath: string) => {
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
  }, [imageCache]);

  useEffect(() => {
    results.forEach((r: any) => {
      const relPath = r.som_rel_path || r.before_image_rel_path || '';
      if (relPath) void loadPreview(relPath);
    });
  }, [results, loadPreview]);

  const handleSearch = useCallback(async () => {
    setSearchLoading(true);
    try {
      const resp = await api.kbSearch({
        text: queryText,
        imageBase64: queryImageDataUri || undefined,
        topK,
      });
      setResults((resp as any)?.results || []);
    } catch (error) {
      console.error('kbSearch failed', error);
      toast.error('检索失败（请检查 DashScope Key / Python 依赖）');
    } finally {
      setSearchLoading(false);
    }
  }, [queryText, queryImageDataUri, topK]);

  const headerSummary = useMemo(() => {
    const pendingWrites = status?.kb?.pendingWrites ?? 0;
    const pendingIngests = status?.kb?.pendingIngests ?? 0;
    return `docs=${docsCount ?? '-'}  pendingWrites=${pendingWrites}  pendingIngests=${pendingIngests}`;
  }, [status, docsCount]);

  return (
    <div className="w-full h-full flex flex-col">
      <DragArea />

      <div className="pl-5 pr-6 py-3 flex items-center gap-2 draggable-area bg-card/70 backdrop-blur border-b border-border/60 shadow-[0_6px_20px_rgba(20,43,78,0.08)]">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5" />
          <div className="font-semibold">知识库</div>
        </div>
        <div className="ml-3 text-xs text-muted-foreground truncate">{headerSummary}</div>
        <div className="flex-1" />
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={{ '-webkit-app-region': 'no-drag' }}
          onClick={handleRevealRoot}
        >
          <FolderOpen className="h-4 w-4" />
          打开目录
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={{ '-webkit-app-region': 'no-drag' }}
          onClick={refreshStatus}
          disabled={statusLoading}
        >
          <RefreshCcw className="h-4 w-4" />
          刷新
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          style={{ '-webkit-app-region': 'no-drag' }}
          onClick={handleRebuild}
        >
          <Wrench className="h-4 w-4" />
          重建索引
        </Button>
      </div>

      <div className="flex-1 p-6 grid grid-cols-1 lg:grid-cols-3 gap-6 overflow-hidden">
        <Card className="lg:col-span-1 h-full overflow-hidden">
          <CardHeader>
            <CardTitle className="text-base">检索</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="text-xs text-muted-foreground break-all">
              Root: {kbRoot || '-'}
            </div>
            {(kbError || pyError) && (
              <div className="text-xs text-destructive break-all">
                {kbError ? `KB: ${kbError}` : ''}
                {kbError && pyError ? '\n' : ''}
                {pyError ? `Python: ${pyError}` : ''}
              </div>
            )}

            <Input
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="例如：导出 报表 PDF / 软件 导出"
            />

            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={50}
                value={topK}
                onChange={(e) => setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 10)))}
              />
              <div className="text-xs text-muted-foreground">TopK</div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => handlePickImage(e.target.files?.[0] || null)}
              />
              <Button
                variant="outline"
                size="sm"
                style={{ '-webkit-app-region': 'no-drag' }}
                onClick={() => setQueryImageDataUri(null)}
                disabled={!queryImageDataUri}
              >
                清除图片
              </Button>
            </div>

            {queryImageDataUri && (
              <img
                src={queryImageDataUri}
                className="w-full rounded-md border border-border/60"
              />
            )}

            <Button
              onClick={handleSearch}
              disabled={searchLoading}
              style={{ '-webkit-app-region': 'no-drag' }}
            >
              {searchLoading ? '检索中…' : '开始检索'}
            </Button>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 h-full overflow-hidden">
          <CardHeader>
            <CardTitle className="text-base">结果</CardTitle>
          </CardHeader>
          <CardContent className="h-[calc(100%-64px)]">
            <ScrollArea className="h-full pr-4">
              {!results.length && (
                <div className="text-sm text-muted-foreground">
                  暂无结果。提示：先跑一次任务让系统自动沉淀，或检查 `DASHSCOPE_API_KEY` / `uv sync`。
                </div>
              )}

              <div className="flex flex-col gap-3">
                {results.map((r: any) => {
                  const relPath = r.som_rel_path || r.before_image_rel_path || '';
                  const preview = relPath ? imageCache[relPath] : null;
                  return (
                    <Card key={r.doc_id} className="border-border/60">
                      <CardContent className="p-4 flex gap-4">
                        <div className="w-[180px] shrink-0">
                          {preview ? (
                            <img
                              src={preview}
                              className="w-full aspect-video object-cover rounded-md border border-border/60"
                            />
                          ) : (
                            <div className="w-full aspect-video rounded-md border border-border/60 bg-muted/40 flex items-center justify-center text-xs text-muted-foreground">
                              loading…
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-sm font-medium truncate">
                              {r.instruction_text || r.doc_id}
                            </div>
                            <div className="text-xs text-muted-foreground shrink-0">
                              score={(Number(r.score) || 0).toFixed(3)}
                            </div>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatMs(r.run_started_at_ms)} · step {r.step_seq ?? '-'}
                          </div>
                          {!!r.assistant_summary && (
                            <div className="text-sm text-foreground/90 line-clamp-3">
                              {r.assistant_summary}
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
