import type { ReactNode } from 'react';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'delayed' | 'neutral';

interface BadgeProps {
  tone?: Tone;
  small?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

/** A status label. The text always carries the meaning; colour only reinforces it. */
export function Badge({ tone = 'neutral', small = false, icon, children }: BadgeProps) {
  return (
    <span className={`badge badge--${tone}${small ? ' badge--sm' : ''}`}>
      {icon}
      {children}
    </span>
  );
}
