import type { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  caption: string;
  icon: LucideIcon;
}

export function MetricCard({ label, value, caption, icon: Icon }: MetricCardProps) {
  return (
    <div className="metric">
      <div className="metric__top">
        <span className="metric__label">{label}</span>
        <span className="metric__icon" aria-hidden><Icon size={16} /></span>
      </div>
      <div className="metric__value">{value}</div>
      <div className="metric__caption">{caption}</div>
    </div>
  );
}
