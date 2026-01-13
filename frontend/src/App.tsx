import { useMemo, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { AgentView } from '@/features/agent';
import { ChatView } from '@/features/chat';
import { DesktopView } from '@/features/desktop';
import { TaskView } from '@/features/task';

type TabKey = 'chat' | 'agent' | 'task' | 'desktop';

export default function App() {
  const [tab, setTab] = useState<TabKey>('chat');

  const content = useMemo(() => {
    switch (tab) {
      case 'chat':
        return <ChatView />;
      case 'agent':
        return <AgentView />;
      case 'task':
        return <TaskView />;
      case 'desktop':
        return <DesktopView />;
      default:
        return null;
    }
  }, [tab]);

  return (
    <AppShell
      title="MAgent GUI"
      tabs={[
        { key: 'chat', label: 'Chat' },
        { key: 'agent', label: 'Agent' },
        { key: 'task', label: 'Task' },
        { key: 'desktop', label: 'Desktop' },
      ]}
      activeTab={tab}
      onTabChange={(next) => setTab(next)}
    >
      {content}
    </AppShell>
  );
}

