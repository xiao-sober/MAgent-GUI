import type { ButtonHTMLAttributes, CSSProperties } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost';
};

export function Button({ variant = 'primary', style, ...props }: ButtonProps) {
  const base: CSSProperties = {
    borderRadius: 10,
    border: '1px solid var(--color-border)',
    padding: '8px 12px',
    cursor: 'pointer',
    fontWeight: 600,
  };

  const variants: Record<NonNullable<ButtonProps['variant']>, CSSProperties> = {
    primary: { background: 'var(--color-accent)', color: 'white', borderColor: 'transparent' },
    ghost: { background: 'transparent', color: 'var(--color-text)' },
  };

  return <button {...props} style={{ ...base, ...variants[variant], ...style }} />;
}
