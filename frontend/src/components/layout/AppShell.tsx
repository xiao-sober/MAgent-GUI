import type { PropsWithChildren } from 'react';
import { Button } from '@/components/common';

type Tab<K extends string> = {
  key: K;
  label: string;
};

type AppShellProps<K extends string> = PropsWithChildren<{
  title: string;
  tabs: Array<Tab<K>>;
  activeTab: K;
  onTabChange: (key: K) => void;
}>;

export function AppShell<K extends string>({
  title,
  tabs,
  activeTab,
  onTabChange,
  children,
}: AppShellProps<K>) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        gridTemplateRows: 'auto 1fr',
        background: 'var(--color-bg)',
      }}
    >
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          borderBottom: '1px solid var(--color-border)',
          background: 'rgba(11,16,32,0.85)',
          backdropFilter: 'blur(10px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontWeight: 800 }}>{title}</div>
          <nav style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {tabs.map((t) => (
              <Button
                key={t.key}
                variant={t.key === activeTab ? 'primary' : 'ghost'}
                onClick={() => onTabChange(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </nav>
        </div>
      </header>

      <main style={{ padding: 16, display: 'grid', placeItems: 'start center' }}>
        <div
          style={{
            width: 'min(1100px, 100%)',
            border: '1px solid var(--color-border)',
            borderRadius: 16,
            background: 'var(--color-surface)',
            padding: 16,
          }}
        >
          {children}
        </div>
      </main>
    </div>
  );
}

