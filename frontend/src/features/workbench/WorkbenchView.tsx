import { useMemo, useState } from 'react';
import { Button, SegmentedControl, Toggle } from '@/components/common';
import { PageHeader } from '@/components/layout';
import { useLocalStorageState } from '@/hooks';
import { AgentPanel } from '@/features/agent';
import { ChatPanel, chatMessages } from '@/features/chat';
import { DesktopStage } from '@/features/desktop';
import { TaskPanel } from '@/features/task';
import type { SettingsState } from '@/features/settings';

type InteractionMode = 'text' | 'voice' | 'video';
type DisplayMode = 'focus' | 'clean' | 'demo';

type WorkbenchViewProps = {
  mode: InteractionMode;
  onModeChange: (mode: InteractionMode) => void;
  settings: SettingsState;
};

const modeOptions = [
  { value: 'text', label: '文字', description: '快速指令' },
  { value: 'voice', label: '语音', description: '实时聆听' },
  { value: 'video', label: '视频', description: '视觉感知' },
] as const;

const quickActions = [
  '生成三步计划',
  '高亮关键信息',
  '整理会议纪要',
  '开始桌面演示',
];

const commandChips = ['总结当前窗口', '提取关键词', '构建任务流程', '切换到专注模式'];
const tabs = [
  { key: 'chat', label: '对话' },
  { key: 'plan', label: '计划' },
  { key: 'status', label: '状态' },
] as const;

export function WorkbenchView({ mode, onModeChange, settings }: WorkbenchViewProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'plan' | 'status'>('chat');
  const [selectedMessageId, setSelectedMessageId] = useState(chatMessages[0]?.id);

  const [drafts, setDrafts] = useLocalStorageState('magent.workbench.drafts', {
    text: '帮我整理当前桌面内容并输出摘要。',
    voice: '演示语音输入中的转写内容…',
    video: '识别当前屏幕中的主要区域。',
  });

  const [voiceActive, setVoiceActive] = useLocalStorageState('magent.workbench.voice', false);
  const [videoActive, setVideoActive] = useLocalStorageState('magent.workbench.video', false);
  const [haloOn, setHaloOn] = useLocalStorageState('magent.workbench.halo', true);
  const [scanOn, setScanOn] = useLocalStorageState('magent.workbench.scan', true);
  const [displayMode, setDisplayMode] = useLocalStorageState<DisplayMode>(
    'magent.workbench.display',
    'demo',
  );

  const focusPoint = useMemo(() => {
    const active = chatMessages.find((message) => message.id === selectedMessageId);
    return active?.focusPoint;
  }, [selectedMessageId]);

  const modeLabel = modeOptions.find((item) => item.value === mode)?.label ?? '文字';
  const modePanel = (() => {
    if (mode === 'text') {
      return (
        <div className="mode-panel">
          <textarea
            value={drafts.text}
            onChange={(event) => setDrafts({ ...drafts, text: event.target.value })}
            placeholder="输入指令..."
          />
          <div className="input-actions">
            <div className="chip-row">
              {commandChips.map((chip) => (
                <button
                  key={chip}
                  className="chip subtle"
                  type="button"
                  onClick={() => setDrafts({ ...drafts, text: chip })}
                >
                  {chip}
                </button>
              ))}
            </div>
            <Button>发送</Button>
          </div>
        </div>
      );
    }

    if (mode === 'voice') {
      return (
        <div className="mode-panel">
          <div className="voice-row">
            <button
              className={`mic-button${voiceActive ? ' active' : ''}`}
              type="button"
              onClick={() => setVoiceActive(!voiceActive)}
            >
              {voiceActive ? '停止' : '开始'}
            </button>
            <div className="voice-status">
              <span className={`status-indicator ${voiceActive ? 'active' : ''}`} />
              {voiceActive ? '正在聆听' : '待机中'}
            </div>
          </div>
          <div className={`wave ${voiceActive ? 'active' : ''}`}>
            {Array.from({ length: 6 }).map((_, index) => (
              <span key={index} />
            ))}
          </div>
          <input
            value={drafts.voice}
            onChange={(event) => setDrafts({ ...drafts, voice: event.target.value })}
            placeholder="语音转写占位"
          />
        </div>
      );
    }

    return (
      <div className="mode-panel">
        <div className="video-preview">
          <div className="preview-label">摄像头预览占位</div>
        </div>
        <div className="tag-row">
          {['专注', '疑问', '执行中', '稳定'].map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </div>
        <div className="input-actions">
          <input
            value={drafts.video}
            onChange={(event) => setDrafts({ ...drafts, video: event.target.value })}
            placeholder="视觉识别标签"
          />
          <Button
            variant={videoActive ? 'soft' : 'primary'}
            onClick={() => setVideoActive(!videoActive)}
          >
            {videoActive ? '停止预览' : '开始预览'}
          </Button>
        </div>
      </div>
    );
  })();

  return (
    <div className="page">
      <PageHeader
        title="Workbench"
        subtitle="多模态交互一屏完成 · 蓝白科幻与古风点缀"
        actions={
          <>
            <Button variant="soft">创建新任务</Button>
            <Button variant="outline">打开悬浮窗</Button>
          </>
        }
      />

      <div className="workbench-grid">
        <section className="panel workbench-left">
          <div className="panel-header">
            <h3>交互模态</h3>
            <span className="panel-tag">UI 状态</span>
          </div>
          <SegmentedControl
            value={mode}
            options={modeOptions}
            onChange={(value) => onModeChange(value as InteractionMode)}
          />

          <div className="panel-block">
            <div className="block-title">快捷操作</div>
            <div className="chip-grid">
              {quickActions.map((action) => (
                <button key={action} className="chip" type="button">
                  {action}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-block">
            <div className="block-title">输入区</div>
            {modePanel}
          </div>
        </section>

        <section className="panel workbench-center">
          <div className="panel-header">
            <h3>屏幕交互态</h3>
            <div className="panel-actions">
              <Toggle
                checked={haloOn}
                onChange={setHaloOn}
                label="交互光环"
              />
            </div>
          </div>
          <DesktopStage
            haloOn={haloOn}
            scanOn={scanOn}
            displayMode={displayMode}
            focusPoint={focusPoint}
            hudIntensity={settings.hudIntensity}
            inkIntensity={settings.inkIntensity}
            modeLabel={modeLabel}
          />
          <div className="screen-controls">
            <label>
              显示模式
              <select
                value={displayMode}
                onChange={(event) => setDisplayMode(event.target.value as DisplayMode)}
              >
                <option value="focus">专注</option>
                <option value="clean">简洁</option>
                <option value="demo">演示</option>
              </select>
            </label>
            <Toggle checked={scanOn} onChange={setScanOn} label="扫描线" />
          </div>
        </section>

        <section className="panel workbench-right">
          <div className="tabs">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                className={activeTab === tab.key ? 'active' : ''}
                onClick={() => setActiveTab(tab.key)}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="tab-content">
            {activeTab === 'chat' ? (
              <ChatPanel
                activeMessageId={selectedMessageId}
                onSelectMessage={(message) => setSelectedMessageId(message.id)}
              />
            ) : null}
            {activeTab === 'plan' ? <TaskPanel /> : null}
            {activeTab === 'status' ? (
              <AgentPanel
                provider={settings.provider}
                model={settings.model}
                permissions={settings.permissions}
                safetyConfirm={settings.safetyConfirm}
              />
            ) : null}
          </div>
        </section>
      </div>

      <div className="status-bar">
        <div className="status-pill">当前模态：{modeLabel}</div>
        <div className="status-pill">模型：{settings.model}</div>
        <div className="status-pill">
          权限：屏幕{settings.permissions.screen ? '开' : '关'} · 麦克风
          {settings.permissions.microphone ? '开' : '关'} · 摄像头
          {settings.permissions.camera ? '开' : '关'}
        </div>
        <div className="status-pill">快捷键：{settings.hotkeys.openAssistant}</div>
      </div>
    </div>
  );
}
