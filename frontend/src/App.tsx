import { useMemo, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { AboutView } from '@/features/about';
import { HistoryView } from '@/features/history';
import { SettingsView, defaultSettings, type SettingsState } from '@/features/settings';
import { WorkbenchView } from '@/features/workbench';
import { useLocalStorageState } from '@/hooks';

type PageKey = 'workbench' | 'settings' | 'history' | 'about';
type InteractionMode = 'text' | 'voice' | 'video';
const navItems = [
  { key: 'workbench', label: 'Workbench', description: '一屏交互中心' },
  { key: 'settings', label: 'Settings', description: '模型与权限' },
  { key: 'history', label: 'History', description: '会话记录' },
  { key: 'about', label: 'About', description: '帮助与说明' },
] as const satisfies Array<{ key: PageKey; label: string; description: string }>;

export default function App() {
  const [page, setPage] = useState<PageKey>('workbench');
  const [mode, setMode] = useLocalStorageState<InteractionMode>('magent.mode', 'text');
  const [settings, setSettings] = useLocalStorageState<SettingsState>(
    'magent.settings',
    defaultSettings,
  );

  const content = useMemo(() => {
    switch (page) {
      case 'workbench':
        return <WorkbenchView mode={mode} onModeChange={setMode} settings={settings} />;
      case 'settings':
        return (
          <SettingsView
            settings={settings}
            onChange={setSettings}
            onReset={() => setSettings(defaultSettings)}
          />
        );
      case 'history':
        return <HistoryView />;
      case 'about':
        return <AboutView />;
      default:
        return null;
    }
  }, [mode, page, setMode, setSettings, settings]);

  return (
    <AppShell
      title="MAgent GUI"
      subtitle="Multimodal Desktop Assistant"
      navItems={navItems}
      activeKey={page}
      onNavigate={setPage}
      theme={settings.theme}
      motion={settings.reduceMotion ? 'reduced' : 'full'}
    >
      {content}
    </AppShell>
  );
}
