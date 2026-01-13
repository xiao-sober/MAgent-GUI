import type { PropsWithChildren } from 'react';

export function Notice({
  title,
  children,
}: PropsWithChildren<{
  title: string;
}>) {
  return (
    <section style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 18, fontWeight: 800 }}>{title}</div>
      <div style={{ color: 'var(--color-muted)' }}>{children}</div>
    </section>
  );
}

