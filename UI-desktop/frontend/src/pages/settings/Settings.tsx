/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
// /apps/ui-tars/src/renderer/src/pages/settings/index.tsx
import { RefreshCcw, Trash } from 'lucide-react';
import { useRef, useEffect, useState } from 'react';
import * as z from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { api } from '@renderer/api';
import { SearchEngineForSettings, VLMProviderV2 } from '@main/store/types';
import { useSetting } from '@renderer/hooks/useSetting';
import { Button } from '@renderer/components/ui/button';
import type { RecordsStatus } from '@main/services/records/recordsService';
import { StatusEnum } from '@ui-tars/shared/types';
import { sessionManager } from '@renderer/db/session';
import { chatManager } from '@renderer/db/chat';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@renderer/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/components/ui/select';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { Input } from '@renderer/components/ui/input';
import { DragArea } from '@renderer/components/Common/drag';
import { BROWSER_OPERATOR } from '@renderer/const';

import { PresetImport } from './PresetImport';
import { Tabs, TabsList, TabsTrigger } from '@renderer/components/ui/tabs';
import { PresetBanner } from './PresetBanner';

import googleIcon from '@resources/icons/google-color.svg?url';
import bingIcon from '@resources/icons/bing-color.svg?url';
import baiduIcon from '@resources/icons/baidu-color.svg?url';
import { REPO_OWNER, REPO_NAME } from '@main/shared/constants';

// 定义表单验证 schema
const formSchema = z.object({
  language: z.enum(['en', 'zh']),
  vlmProvider: z.nativeEnum(VLMProviderV2, {
    message: '请选择 VLM Provider 以提升分辨率',
  }),
  vlmBaseUrl: z.string().url(),
  vlmApiKey: z.string().min(1),
  vlmModelName: z.string().min(1),
  maxLoopCount: z.number().min(25).max(200),
  loopIntervalInMs: z.number().min(0).max(3000),
  searchEngineForBrowser: z.nativeEnum(SearchEngineForSettings),
  reportStorageBaseUrl: z.string().optional(),
  utioBaseUrl: z.string().optional(),
});

const SECTIONS = {
  vlm: 'VLM 设置',
  chat: '对话设置',
  report: '报告设置',
  general: '通用',
} as const;

export default function Settings() {
  const { settings, updateSetting, clearSetting, updatePresetFromRemote } =
    useSetting();
  const [isPresetModalOpen, setPresetModalOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('vlm');
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [recordsStatus, setRecordsStatus] = useState<RecordsStatus | null>(null);
  const [recordsStatusLoading, setRecordsStatusLoading] = useState(false);
  const [migrationRunning, setMigrationRunning] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState('');

  const [updateLoading, setUpdateLoading] = useState(false);
  const [updateDetail, setUpdateDetail] = useState<{
    currentVersion: string;
    version: string;
    link: string | null;
  } | null>();

  const handleCheckForUpdates = async () => {
    setUpdateLoading(true);
    try {
      const detail = await api.checkForUpdatesDetail();
      console.log('detail', detail);

      if (detail.updateInfo) {
        setUpdateDetail({
          currentVersion: detail.currentVersion,
          version: detail.updateInfo.version,
          link: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/v${detail.updateInfo.version}`,
        });
        return;
      } else if (!detail.isPackaged) {
        toast.info('未打包版本不支持检查更新！');
      } else {
        toast.success('暂无更新', {
          description: `当前版本：${detail.currentVersion} 已是最新版本`,
          position: 'top-right',
          richColors: true,
        });
      }
    } catch (error) {
      console.error('Failed to check for updates:', error);
    } finally {
      setUpdateLoading(false);
    }
  };

  const isRemoteAutoUpdatedPreset =
    settings?.presetSource?.type === 'remote' &&
    settings.presetSource.autoUpdate;

  console.log('initialValues', settings);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      language: 'zh',
      vlmBaseUrl: '',
      vlmApiKey: '',
      vlmModelName: '',
      maxLoopCount: 100,
      loopIntervalInMs: 1000,
      reportStorageBaseUrl: '',
      searchEngineForBrowser: SearchEngineForSettings.GOOGLE,
      utioBaseUrl: '',
      ...settings,
    },
  });
  useEffect(() => {
    if (Object.keys(settings)) {
      form.reset({
        language: settings.language,
        vlmProvider: settings.vlmProvider,
        vlmBaseUrl: settings.vlmBaseUrl,
        vlmApiKey: settings.vlmApiKey,
        vlmModelName: settings.vlmModelName,
        maxLoopCount: settings.maxLoopCount,
        loopIntervalInMs: settings.loopIntervalInMs,
        searchEngineForBrowser: settings.searchEngineForBrowser,
        reportStorageBaseUrl: settings.reportStorageBaseUrl,
        utioBaseUrl: settings.utioBaseUrl,
      });
    }
  }, [settings, form]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        });
      },
      { threshold: 0.5 },
    );

    Object.values(sectionRefs.current).forEach((ref) => {
      if (ref) observer.observe(ref);
    });

    return () => observer.disconnect();
  }, []);

  const scrollToSection = (section: string) => {
    sectionRefs.current[section]?.scrollIntoView({ behavior: 'smooth' });
  };

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    console.log('onSubmit', values);

    updateSetting(values);
    // toast.success('Settings saved successfully');
    // await api.closeSettingsWindow();
    await api.showMainWindow();
  };

  const onCancel = async () => {
    // await api.closeSettingsWindow();
  };

  const handlePresetModal = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setPresetModalOpen(true);
  };

  const handleUpdatePreset = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    try {
      await updatePresetFromRemote();
      toast.success('预设更新成功');
    } catch (error) {
      toast.error('更新预设失败', {
        description: error instanceof Error ? error.message : '发生未知错误',
      });
    }
  };

  const handleResetPreset = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    await window.electron.setting.resetPreset();
    toast.success('已成功切换为手动模式', {
      duration: 1500,
    });
  };

  const handleClearSettings = async () => {
    try {
      await clearSetting();
      toast.success('已清空所有设置');
    } catch (error) {
      toast.error('清空设置失败', {
        description: error instanceof Error ? error.message : '发生未知错误',
      });
    }
  };

  const refreshRecordsStatus = async () => {
    setRecordsStatusLoading(true);
    try {
      const status = await api.recordsGetStatus();
      setRecordsStatus(status);
    } catch (error) {
      console.error('recordsGetStatus failed:', error);
      toast.error('获取 MySQL 记录存储状态失败', {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setRecordsStatusLoading(false);
    }
  };

  useEffect(() => {
    refreshRecordsStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const splitRuns = (messages: any[]) => {
    const startIndexes: number[] = [];
    for (let i = 0; i < messages.length; i += 1) {
      const m = messages[i];
      if (m?.from === 'human' && m?.value && m.value !== '<image>') {
        startIndexes.push(i);
      }
    }

    if (startIndexes.length === 0) {
      return messages.length ? [messages] : [];
    }

    const runs: any[][] = [];
    for (let i = 0; i < startIndexes.length; i += 1) {
      const start = startIndexes[i]!;
      const end = i + 1 < startIndexes.length ? startIndexes[i + 1]! : messages.length;
      const slice = messages.slice(start, end);
      if (slice.length) runs.push(slice);
    }
    return runs;
  };

  const inferRunStatus = (runMessages: any[]) => {
    const allActions =
      runMessages
        .filter((m) => m?.from === 'gpt' && Array.isArray(m?.predictionParsed))
        .flatMap((m) => m.predictionParsed) || [];

    if (allActions.some((a) => a?.action_type === 'call_user')) {
      return StatusEnum.CALL_USER;
    }
    if (allActions.some((a) => a?.action_type === 'finished')) {
      return StatusEnum.END;
    }
    return StatusEnum.END;
  };

  const migrateLocalHistoryToMysql = async () => {
    if (migrationRunning) return;

    setMigrationRunning(true);
    setMigrationProgress('准备迁移...');

    try {
      const status = await api.recordsGetStatus();
      setRecordsStatus(status);

      if (!status.enabled) {
        toast.error('MySQL 记录存储未启用', {
          description:
            '请先在 UI-desktop/.env 配置 MAGENT_MYSQL_* 与 MAGENT_ARTIFACT_ROOT（例如 E:\\\\MySQL\\\\magent_artifacts），并重启应用。',
        });
        return;
      }

      const sessions = await sessionManager.getAllSessions();
      const orderedSessions = [...sessions].sort(
        (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
      );

      let totalRuns = 0;
      for (const s of orderedSessions) {
        // eslint-disable-next-line no-await-in-loop
        const msgs = (await chatManager.getSessionMessages(s.id)) || [];
        totalRuns += splitRuns(msgs as any[]).length;
      }

      let doneRuns = 0;
      for (const s of orderedSessions) {
        // eslint-disable-next-line no-await-in-loop
        const allMessages = (await chatManager.getSessionMessages(s.id)) || [];
        const runs = splitRuns(allMessages as any[]);

        for (let r = 0; r < runs.length; r += 1) {
          const runMessages = runs[r]!;
          const first = runMessages[0];
          const last = runMessages[runMessages.length - 1];

          const runStartedAtMs =
            first?.timing?.start || first?.timing?.end || Date.now();
          const runEndedAtMs = last?.timing?.end || last?.timing?.start || Date.now();
          const instructionText = String(first?.value || '');
          const inferredStatus = inferRunStatus(runMessages);

          // Chunk by rough payload size (avoid oversized IPC payloads).
          const MAX_CHUNK_CHARS = 1_500_000;
          let seqInRun = 1;
          let i = 0;
          while (i < runMessages.length) {
            let chunkSize = 0;
            const chunk: any[] = [];

            while (i < runMessages.length) {
              const m = runMessages[i]!;
              const size =
                (m?.value?.length || 0) +
                (m?.screenshotBase64?.length || 0) +
                (m?.screenshotBase64WithElementMarker?.length || 0);

              if (chunk.length > 0 && chunkSize + size > MAX_CHUNK_CHARS) {
                break;
              }

              chunk.push(m);
              chunkSize += size;
              i += 1;

              if (chunkSize >= MAX_CHUNK_CHARS) {
                break;
              }
            }

            const isFinal = i >= runMessages.length;

            setMigrationProgress(
              `迁移中：会话 ${s.id} / run ${r + 1}/${runs.length}（总 ${doneRuns + 1}/${totalRuns}）`,
            );

            // eslint-disable-next-line no-await-in-loop
            await api.recordsMigrateImportRunChunk({
              sessionId: s.id,
              sessionName: s.name,
              sessionOperator: (s.meta as any)?.operator || settings?.operator || '',
              sessionMetaJson: s.meta,
              sessionCreatedAtMs: s.createdAt,
              sessionUpdatedAtMs: s.updatedAt,
              runStartedAtMs,
              instructionText,
              startSeqInRun: seqInRun,
              messages: chunk,
              finalize: isFinal,
              status: isFinal ? inferredStatus : undefined,
              endedAtMs: isFinal ? runEndedAtMs : undefined,
            });

            seqInRun += chunk.length;
          }

          doneRuns += 1;
        }
      }

      setMigrationProgress(`迁移完成：共 ${doneRuns}/${totalRuns} 个 run`);
      toast.success('迁移完成', {
        description: `已迁移 ${doneRuns} 个 run 到 MySQL`,
      });
    } catch (error) {
      console.error('migration failed:', error);
      toast.error('迁移失败', {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setMigrationRunning(false);
      await refreshRecordsStatus();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <DragArea />

      <div className="flex-1 px-6 pb-6 pt-4 overflow-hidden">
        <div className="grid h-full grid-cols-[220px_minmax(0,1fr)] gap-6">
          <Tabs
            orientation="vertical"
            value={activeSection}
            onValueChange={scrollToSection}
            className="w-full"
          >
            <TabsList className="magent-tabs-rail flex flex-col h-auto bg-transparent p-0 gap-1 border-0 shadow-none">
              {Object.entries(SECTIONS).map(([key, label]) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  className="justify-start w-full rounded-lg border border-transparent px-3 py-2 text-sm data-[state=active]:border-primary/40 data-[state=active]:bg-primary/10 data-[state=active]:text-foreground"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <ScrollArea className="magent-panel flex-1 overflow-hidden">
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="space-y-10 p-6"
              >
              <div
                id="vlm"
                ref={(el) => {
                  sectionRefs.current.vlm = el;
                }}
                className="space-y-6"
              >
                <h2 className="text-base font-display tracking-[0.18em] text-foreground/80">
                  {SECTIONS.vlm}
                </h2>
                {!isRemoteAutoUpdatedPreset && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePresetModal}
                  >
                    导入预设配置
                  </Button>
                )}
                {isRemoteAutoUpdatedPreset && (
                  <PresetBanner
                    url={settings.presetSource?.url}
                    date={settings.presetSource?.lastUpdated}
                    handleUpdatePreset={handleUpdatePreset}
                    handleResetPreset={handleResetPreset}
                  />
                )}
                {/* Model Settings Fields */}
                <FormField
                  control={form.control}
                  name="language"
                  render={({ field }) => {
                    return (
                      <FormItem>
                        <FormLabel>语言</FormLabel>
                        <Select
                          disabled={isRemoteAutoUpdatedPreset}
                          onValueChange={field.onChange}
                          value={field.value}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="选择语言" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="en">英语</SelectItem>
                            <SelectItem value="zh">中文</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    );
                  }}
                />
                {/* VLM Provider */}
                <FormField
                  control={form.control}
                  name="vlmProvider"
                  render={({ field }) => {
                    return (
                      <FormItem>
                        <FormLabel>VLM Provider</FormLabel>
                        <Select
                          disabled={isRemoteAutoUpdatedPreset}
                          onValueChange={field.onChange}
                          value={field.value}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="选择 VLM Provider" />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.values(VLMProviderV2).map((provider) => (
                              <SelectItem key={provider} value={provider}>
                                {provider}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
                {/* VLM Base URL */}
                <FormField
                  control={form.control}
                  name="vlmBaseUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>VLM Base URL</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isRemoteAutoUpdatedPreset}
                          placeholder="请输入 VLM Base URL"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {/* VLM API Key */}
                <FormField
                  control={form.control}
                  name="vlmApiKey"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>VLM API Key</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isRemoteAutoUpdatedPreset}
                          placeholder="请输入 VLM API Key"
                          {...field}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                {/* VLM Model Name */}
                <FormField
                  control={form.control}
                  name="vlmModelName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>VLM 模型名称</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isRemoteAutoUpdatedPreset}
                          placeholder="请输入模型名称"
                          {...field}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
              {/* Chat Settings */}
              <div
                id="chat"
                ref={(el) => {
                  sectionRefs.current.chat = el;
                }}
                className="magent-section space-y-6"
              >
                <h2 className="text-base font-display tracking-[0.18em] text-foreground/80">
                  {SECTIONS.chat}
                </h2>
                <FormField
                  control={form.control}
                  name="maxLoopCount"
                  render={({ field }) => {
                    // console.log('field', field);
                    return (
                      <FormItem>
                        <FormLabel>最大循环次数</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            // disabled={isRemoteAutoUpdatedPreset}
                            placeholder="请输入 25-200 之间的数字"
                            {...field}
                            value={field.value === 0 ? '' : field.value}
                            onChange={(e) =>
                              field.onChange(Number(e.target.value))
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
                <FormField
                  control={form.control}
                  name="loopIntervalInMs"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>循环等待时间（毫秒）</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          // disabled={isRemoteAutoUpdatedPreset}
                          placeholder="请输入 0-3000 之间的数字"
                          {...field}
                          value={field.value === 0 ? '' : field.value}
                          onChange={(e) =>
                            field.onChange(Number(e.target.value))
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="searchEngineForBrowser"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        用于 {BROWSER_OPERATOR} 的搜索引擎：
                      </FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger className="w-[124px]">
                            <SelectValue placeholder="选择搜索引擎" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={SearchEngineForSettings.GOOGLE}>
                            <div className="flex items-center gap-2">
                              <img
                                src={googleIcon}
                                alt="Google"
                                className="w-4 h-4"
                              />
                              <span>Google</span>
                            </div>
                          </SelectItem>
                          <SelectItem value={SearchEngineForSettings.BING}>
                            <div className="flex items-center gap-2">
                              <img
                                src={bingIcon}
                                alt="Bing"
                                className="w-4 h-4"
                              />
                              <span>Bing</span>
                            </div>
                          </SelectItem>
                          <SelectItem value={SearchEngineForSettings.BAIDU}>
                            <div className="flex items-center gap-2">
                              <img
                                src={baiduIcon}
                                alt="Baidu"
                                className="w-4 h-4"
                              />
                              <span>百度</span>
                            </div>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div
                id="report"
                ref={(el) => {
                  sectionRefs.current.report = el;
                }}
                className="magent-section space-y-6"
              >
                <h2 className="text-base font-display tracking-[0.18em] text-foreground/80">
                  {SECTIONS.report}
                </h2>
                {/* Report Settings Fields */}
                <FormField
                  control={form.control}
                  name="reportStorageBaseUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>报告存储 Base URL</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isRemoteAutoUpdatedPreset}
                          placeholder="https://your-report-storage-endpoint.com/upload"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {/* UTIO Base URL */}
                <FormField
                  control={form.control}
                  name="utioBaseUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>UTIO Base URL</FormLabel>
                      <FormControl>
                        <Input
                          disabled={isRemoteAutoUpdatedPreset}
                          placeholder="https://your-utio-endpoint.com/collect"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="h-50"></div>
              </div>

              <div
                id="general"
                ref={(el) => {
                  sectionRefs.current.general = el;
                }}
                className="magent-section space-y-6"
              >
                <h2 className="text-base font-display tracking-[0.18em] text-foreground/80">
                  {SECTIONS.general}
                </h2>
                <Button
                  variant="outline"
                  type="button"
                  disabled={updateLoading}
                  onClick={handleCheckForUpdates}
                >
                  <RefreshCcw
                    className={`h-4 w-4 mr-2 ${updateLoading ? 'animate-spin' : ''}`}
                  />
                  {updateLoading ? '检查中...' : '检查更新'}
                </Button>
                {updateDetail?.version && (
                  <div className="text-sm text-gray-500">
                    {`${updateDetail.currentVersion} -> ${updateDetail.version}（最新）`}
                  </div>
                )}
                {updateDetail?.link && (
                  <div className="text-sm text-gray-500">
                    发布说明：{' '}
                    <a
                      href={updateDetail.link}
                      target="_blank"
                      className="underline"
                      rel="noreferrer"
                    >
                      {updateDetail.link}
                    </a>
                  </div>
                )}

                <div className="rounded-xl border border-border/60 bg-card/40 p-4 space-y-3">
                  <div className="text-sm font-medium">MySQL 操作记录</div>
                  <div className="text-xs text-muted-foreground break-all">
                    {recordsStatus
                      ? `状态：${recordsStatus.enabled ? '已启用' : '未启用'}；Artifact Root：${recordsStatus.artifactRoot || '未配置'}`
                      : '状态：未知'}
                  </div>
                  {recordsStatus?.mysql && (
                    <div className="text-xs text-muted-foreground break-all">
                      {`MySQL：${
                        recordsStatus.mysql.connected ? '已连接' : '未连接'
                      }；${recordsStatus.mysql.host || ''}:${
                        recordsStatus.mysql.port || ''
                      }/${recordsStatus.mysql.database || ''}`}
                    </div>
                  )}

                  <div className="flex gap-3 flex-wrap">
                    <Button
                      variant="outline"
                      type="button"
                      disabled={recordsStatusLoading || migrationRunning}
                      onClick={refreshRecordsStatus}
                    >
                      {recordsStatusLoading ? '刷新中...' : '刷新状态'}
                    </Button>
                    <Button
                      variant="outline"
                      type="button"
                      disabled={migrationRunning}
                      onClick={migrateLocalHistoryToMysql}
                    >
                      {migrationRunning ? '迁移中...' : '迁移本地历史到 MySQL'}
                    </Button>
                  </div>

                  {!!migrationProgress && (
                    <div className="text-xs text-muted-foreground break-all">
                      {migrationProgress}
                    </div>
                  )}
                </div>
                <div className="h-50" />
              </div>
              </form>
            </Form>
          </ScrollArea>
        </div>
      </div>

      <div className="border-t border-border/60 p-4 bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60 shadow-[0_-6px_24px_rgba(20,43,78,0.08)]">
        <div className="flex justify-between items-center">
          <Button
            variant="outline"
            type="button"
            className="text-red-400 border-red-400 hover:bg-red-50 hover:text-red-500"
            onClick={handleClearSettings}
          >
            <Trash className="h-4 w-4" />
            清空
          </Button>
          <div className="flex gap-4">
            <Button variant="outline" type="button" onClick={onCancel}>
              取消
            </Button>
            <Button type="submit" onClick={form.handleSubmit(onSubmit)}>
              保存
            </Button>
          </div>
        </div>
      </div>

      <PresetImport
        isOpen={isPresetModalOpen}
        onClose={() => setPresetModalOpen(false)}
      />
    </div>
  );
}

export { Settings as Component };
