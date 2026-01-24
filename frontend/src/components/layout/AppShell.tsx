import type { PropsWithChildren } from 'react';

type NavItem<K extends string> = {
  key: K;
  label: string;
  description?: string;
};

type AppShellProps<K extends string> = PropsWithChildren<{
  title: string;
  subtitle?: string;
  navItems: Array<NavItem<K>>;
  activeKey: K;
  onNavigate: (key: K) => void;
  theme?: 'day' | 'night';
  motion?: 'full' | 'reduced';
}>;

export function AppShell<K extends string>({
  title,
  subtitle,
  navItems,
  activeKey,
  onNavigate,
  theme = 'day',
  motion = 'full',
  children,
}: AppShellProps<K>) {
  return (
    <div className="app" data-theme={theme} data-motion={motion}>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-title">{title}</div>
            <div className="brand-subtitle">{subtitle ?? 'Multimodal Desktop Agent'}</div>
          </div>
          <nav className="nav">
            {navItems.map((item) => (
              <button
                key={item.key}
                className={`nav-button${item.key === activeKey ? ' active' : ''}`}
                onClick={() => onNavigate(item.key)}
                type="button"
                aria-current={item.key === activeKey ? 'page' : undefined}
              >
                <span className="nav-label">{item.label}</span>
                {item.description ? (
                  <span className="nav-description">{item.description}</span>
                ) : null}
              </button>
            ))}
          </nav>
          <div className="nav-footer">
            <div className="info-pill">V0 UI Prototype</div>
            <div className="info-text">UI-only, no real execution.</div>
          </div>
        </aside>

        <main className="main">{children}</main>
      </div>
    </div>
  );
}
