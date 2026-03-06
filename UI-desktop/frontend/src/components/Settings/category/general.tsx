import { useEffect, useState } from 'react';
import { Button } from '@renderer/components/ui/button';
import { RefreshCcw } from 'lucide-react';
import { api } from '@renderer/api';
import { toast } from 'sonner';

import { REPO_OWNER, REPO_NAME } from '@main/shared/constants';
import type { RecordsStatus } from '@main/services/records/recordsService';
import { sessionManager } from '@renderer/db/session';
import { chatManager } from '@renderer/db/chat';
import { useSetting } from '@renderer/hooks/useSetting';
import { StatusEnum } from '@ui-tars/shared/types';

export const GeneralSettings = () => {
  const { settings } = useSetting();
  const [updateLoading, setUpdateLoading] = useState(false);
  const [updateDetail, setUpdateDetail] = useState<{
    currentVersion: string;
    version: string;
    link: string | null;
  } | null>();

  const [recordsStatus, setRecordsStatus] = useState<RecordsStatus | null>(null);
  const [recordsStatusLoading, setRecordsStatusLoading] = useState(false);
  const [migrationRunning, setMigrationRunning] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState('');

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
      const end =
        i + 1 < startIndexes.length ? startIndexes[i + 1]! : messages.length;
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
          const runEndedAtMs =
            last?.timing?.end || last?.timing?.start || Date.now();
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
              sessionOperator: String(
                (s.meta as any)?.operator || settings.operator || '',
              ),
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
    <>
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
        <div className="text-sm text-muted-foreground">
          {`${updateDetail.currentVersion} -> ${updateDetail.version}（最新）`}
        </div>
      )}
      {updateDetail?.link && (
        <div className="text-sm text-muted-foreground">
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

      <div className="mt-4 rounded-xl border border-border/60 bg-card/40 p-4 space-y-3">
        <div className="text-sm font-medium">MySQL 操作记录</div>
        <div className="text-xs text-muted-foreground break-all">
          {recordsStatus
            ? `状态：${recordsStatus.enabled ? '已启用' : '未启用'}，artifact root：${recordsStatus.artifactRoot || '未配置'}`
            : '状态：未知'}
        </div>
        {recordsStatus?.mysql && (
          <div className="text-xs text-muted-foreground break-all">
            {`MySQL：${recordsStatus.mysql.connected ? '已连接' : '未连接'}，${recordsStatus.mysql.host || ''}:${recordsStatus.mysql.port || ''}/${recordsStatus.mysql.database || ''}`}
          </div>
        )}
        {!!recordsStatus?.lastError && (
          <div className="text-xs text-destructive break-all">
            错误：{recordsStatus.lastError}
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
    </>
  );
};
