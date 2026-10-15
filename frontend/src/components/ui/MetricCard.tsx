import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  /** Primary caption text. */
  caption?: string;
  /** Alias for caption (legacy callers). */
  subtext?: string;
  icon: LucideIcon;
  /** Unused display prop kept for backward compatibility with legacy pages. */
  accentColor?: string;
  /** Unused display prop kept for backward compatibility with legacy pages. */
  iconBgColor?: string;
}

export function MetricCard({ label, value, caption, subtext, icon: Icon }: MetricCardProps) {
  return (
    <div className="metric">
      <div className="metric__top">
        <span className="metric__label">{label}</span>
        <span className="metric__icon" aria-hidden><Icon size={16} /></span>
      </div>
      <div className="metric__value">{value}</div>
      <div className="metric__caption">{caption ?? subtext}</div>
    </div>
  );
}
