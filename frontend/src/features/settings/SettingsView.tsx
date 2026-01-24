import { useEffect, useState } from 'react';
import { Button, SegmentedControl, Toggle } from '@/components/common';
import { PageHeader } from '@/components/layout';
import type { SettingsState } from './types';

type SectionKey = 'model' | 'permissions' | 'appearance' | 'hotkeys' | 'about';

const sections: Array<{ key: SectionKey; label: string; description: string }> = [
  { key: 'model', label: '模型与推理', description: '供应商、模型、参数' },
  { key: 'permissions', label: '权限与安全', description: '屏幕与设备权限' },
  { key: 'appearance', label: '交互与外观', description: '主题、HUD、动效' },
  { key: 'hotkeys', label: '快捷键', description: '效率入口' },
  { key: 'about', label: '关于与反馈', description: '版本与说明' },
];
const permissionItems = [
  { key: 'screen', label: '屏幕读取权限', aria: '屏幕读取权限' },
  { key: 'microphone', label: '麦克风权限', aria: '麦克风权限' },
  { key: 'camera', label: '摄像头权限', aria: '摄像头权限' },
] as const;

const hotkeyItems = [
  { key: 'openAssistant', label: '呼出助手' },
  { key: 'startVoice', label: '开始语音' },
  { key: 'toggleHalo', label: '切换屏幕光环' },
] as const;

type SettingsViewProps = {
  settings: SettingsState;
  onChange: (settings: SettingsState) => void;
  onReset: () => void;
};

export function SettingsView({ settings, onChange, onReset }: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SectionKey>('model');
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const updateSettings = (next: Partial<SettingsState>) => {
    onChange({ ...settings, ...next });
  };

  const updatePermissions = (next: Partial<SettingsState['permissions']>) => {
    updateSettings({ permissions: { ...settings.permissions, ...next } });
  };

  const updateHotkeys = (next: Partial<SettingsState['hotkeys']>) => {
    updateSettings({ hotkeys: { ...settings.hotkeys, ...next } });
  };

  const sectionRenderers: Record<SectionKey, () => JSX.Element> = {
    model: () => (
      <div className="settings-card">
        <h3>模型与推理</h3>
        <div className="form-row">
          <label>模型提供商</label>
          <select
            value={settings.provider}
            onChange={(event) =>
              updateSettings({ provider: event.target.value as SettingsState['provider'] })
            }
          >
            <option value="OpenAI">OpenAI</option>
            <option value="Anthropic">Anthropic</option>
            <option value="Local">本地占位</option>
          </select>
        </div>
        <div className="form-row">
          <label>模型选择</label>
          <select
            value={settings.model}
            onChange={(event) =>
              updateSettings({ model: event.target.value as SettingsState['model'] })
            }
          >
            <option value="GPT-4o">GPT-4o</option>
            <option value="Claude 3.5">Claude 3.5</option>
            <option value="Custom">Custom</option>
          </select>
        </div>
        <div className="form-row">
          <label>温度</label>
          <div className="range-row">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.temperature}
              onChange={(event) => updateSettings({ temperature: Number(event.target.value) })}
            />
            <span>{settings.temperature.toFixed(2)}</span>
          </div>
        </div>
        <div className="form-row">
          <label>最大输出</label>
          <input
            type="number"
            value={settings.maxTokens}
            onChange={(event) => updateSettings({ maxTokens: Number(event.target.value) })}
          />
        </div>
      </div>
    ),
    permissions: () => (
      <div className="settings-card">
        <h3>权限与安全</h3>
        {permissionItems.map((item) => (
          <div key={item.key} className="form-row split">
            <label>{item.label}</label>
            <Toggle
              checked={settings.permissions[item.key]}
              aria-label={item.aria}
              onChange={(checked) =>
                updatePermissions({ [item.key]: checked } as Partial<SettingsState['permissions']>)
              }
            />
          </div>
        ))}
        <div className="form-row split">
          <label>安全模式（执行前确认）</label>
          <Toggle
            checked={settings.safetyConfirm}
            aria-label="安全模式"
            onChange={(checked) => updateSettings({ safetyConfirm: checked })}
          />
        </div>
        <p className="form-note">
          GUI Agent 通常通过截图、鼠标键盘与滚动来完成操作。本期仅展示 UI 状态。
        </p>
      </div>
    ),
    appearance: () => (
      <div className="settings-card">
        <h3>交互与外观</h3>
        <div className="form-row">
          <label>主题</label>
          <SegmentedControl
            value={settings.theme}
            options={[
              { value: 'day', label: '蓝白' },
              { value: 'night', label: '夜间蓝黑' },
            ]}
            onChange={(value) => updateSettings({ theme: value })}
          />
        </div>
        <div className="form-row">
          <label>科幻 HUD 强度</label>
          <div className="range-row">
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={settings.hudIntensity}
              onChange={(event) => updateSettings({ hudIntensity: Number(event.target.value) })}
            />
            <span>{settings.hudIntensity}%</span>
          </div>
        </div>
        <div className="form-row">
          <label>古风纹样强度</label>
          <div className="range-row">
            <input
              type="range"
              min={10}
              max={80}
              step={5}
              value={settings.inkIntensity}
              onChange={(event) => updateSettings({ inkIntensity: Number(event.target.value) })}
            />
            <span>{settings.inkIntensity}%</span>
          </div>
        </div>
        <div className="form-row split">
          <label>减少动效</label>
          <Toggle
            checked={settings.reduceMotion}
            aria-label="减少动效"
            onChange={(checked) => updateSettings({ reduceMotion: checked })}
          />
        </div>
      </div>
    ),
    hotkeys: () => (
      <div className="settings-card">
        <h3>快捷键</h3>
        {hotkeyItems.map((item) => (
          <div key={item.key} className="form-row">
            <label>{item.label}</label>
            <input
              value={settings.hotkeys[item.key]}
              onChange={(event) =>
                updateHotkeys({ [item.key]: event.target.value } as Partial<
                  SettingsState['hotkeys']
                >)
              }
            />
          </div>
        ))}
      </div>
    ),
    about: () => (
      <div className="settings-card">
        <h3>关于与反馈</h3>
        <div className="about-block">
          <div>版本信息：MAgent GUI Prototype · V0.1</div>
          <div>开源声明：占位</div>
          <div>问题反馈：跳转 About 页面</div>
        </div>
      </div>
    ),
  };

  const sectionContent = sectionRenderers[activeSection]();

  return (
    <div className="page">
      <PageHeader
        title="系统设置"
        subtitle="模型、权限与外观全部在此配置。"
        actions={
          <>
            <Button
              variant="soft"
              onClick={() => {
                setToast('设置已保存');
              }}
            >
              保存设置
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                onReset();
                setToast('已恢复默认设置');
              }}
            >
              恢复默认
            </Button>
          </>
        }
      />

      <div className="settings-shell">
        <aside className="settings-nav">
          {sections.map((section) => (
            <button
              key={section.key}
              className={`settings-link${activeSection === section.key ? ' active' : ''}`}
              onClick={() => setActiveSection(section.key)}
              type="button"
            >
              <span>{section.label}</span>
              <span className="settings-description">{section.description}</span>
            </button>
          ))}
        </aside>

        <section className="settings-content">{sectionContent}</section>
      </div>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
