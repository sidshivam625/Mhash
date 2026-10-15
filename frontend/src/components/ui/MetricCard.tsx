import React from 'react';
import { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  label: string;
  value: string | number;
  subtext: string;
  icon: LucideIcon;
  badge?: string;
  accentColor?: string;
  iconBgColor?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  subtext,
  icon: Icon,
  badge,
  accentColor = 'var(--color-accent-blue)',
  iconBgColor = 'var(--color-accent-blue-subtle)'
}) => {
  return (
    <div
      className="card"
      style={{
        padding: 'var(--space-4)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
        <span style={{ fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-semibold)', color: 'var(--color-text-secondary)' }}>
          {label}
        </span>
        <div
          style={{
            width: '32px',
            height: '32px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: iconBgColor,
            color: accentColor,
            display: 'grid',
            placeItems: 'center'
          }}
          aria-hidden="true"
        >
          <Icon size={16} />
        </div>
      </div>

      <div style={{ marginTop: 'var(--space-3)' }}>
        <div style={{ fontSize: 'var(--font-size-2xl)', fontWeight: 'var(--font-weight-black)', color: 'var(--color-navy-900)', letterSpacing: '-0.03em' }}>
          {value}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginTop: 'var(--space-1)' }}>
          {badge && (
            <span
              style={{
                fontSize: 'var(--font-size-xs)',
                fontWeight: 'var(--font-weight-bold)',
                padding: '1px 6px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--status-supported-bg)',
                color: 'var(--status-supported-text)'
              }}
            >
              {badge}
            </span>
          )}
          <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
            {subtext}
          </span>
        </div>
      </div>
    </div>
  );
};
