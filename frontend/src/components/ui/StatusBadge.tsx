import React from 'react';
import { EvidenceStatus, EvidenceSeverity } from '../../types/evidence';
import { CheckCircle2, Clock, AlertTriangle, HelpCircle, AlertCircle, Eye } from 'lucide-react';

interface StatusBadgeProps {
  status: EvidenceStatus | string;
  label?: string;
  severity?: EvidenceSeverity;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  severity,
  size = 'md'
}) => {
  // Determine text, icon, and colors
  let displayLabel = label;
  let bgVar = '--status-unknown-bg';
  let textVar = '--status-unknown-text';
  let borderVar = '--status-unknown-border';
  let IconComponent = HelpCircle;

  switch (status) {
    case 'supported':
      displayLabel = displayLabel || 'Recently Supported';
      bgVar = '--status-supported-bg';
      textVar = '--status-supported-text';
      borderVar = '--status-supported-border';
      IconComponent = CheckCircle2;
      break;
    case 'ageing':
      displayLabel = displayLabel || 'Needs Reconfirmation';
      bgVar = '--status-ageing-bg';
      textVar = '--status-ageing-text';
      borderVar = '--status-ageing-border';
      IconComponent = Clock;
      break;
    case 'contested':
      displayLabel = displayLabel || 'Contested / Discrepancy';
      bgVar = '--status-contested-bg';
      textVar = '--status-contested-text';
      borderVar = '--status-contested-border';
      IconComponent = AlertTriangle;
      break;
    case 'delayed':
      displayLabel = displayLabel || 'Update Delayed';
      bgVar = '--status-delayed-bg';
      textVar = '--status-delayed-text';
      borderVar = '--status-delayed-border';
      IconComponent = AlertCircle;
      break;
    case 'pending_review':
      displayLabel = displayLabel || 'Pending Review';
      bgVar = '--status-pending-bg';
      textVar = '--status-pending-text';
      borderVar = '--status-pending-border';
      IconComponent = Eye;
      break;
    case 'unknown':
    default:
      displayLabel = displayLabel || (typeof status === 'string' ? status : 'Unknown');
      IconComponent = HelpCircle;
      break;
  }

  // Override if explicit severity is supplied
  if (severity === 'red') {
    bgVar = '--status-contested-bg';
    textVar = '--status-contested-text';
    borderVar = '--status-contested-border';
  } else if (severity === 'amber') {
    bgVar = '--status-ageing-bg';
    textVar = '--status-ageing-text';
    borderVar = '--status-ageing-border';
  } else if (severity === 'green') {
    bgVar = '--status-supported-bg';
    textVar = '--status-supported-text';
    borderVar = '--status-supported-border';
  }

  const isSmall = size === 'sm';

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: isSmall ? '2px 6px' : '3px 8px',
        fontSize: isSmall ? 'var(--font-size-xs)' : 'var(--font-size-sm)',
        fontWeight: 'var(--font-weight-semibold)',
        borderRadius: 'var(--radius-full)',
        backgroundColor: `var(${bgVar})`,
        color: `var(${textVar})`,
        border: `1px solid var(${borderVar})`,
        whiteSpace: 'nowrap',
        lineHeight: 1.2
      }}
      role="status"
    >
      <IconComponent size={isSmall ? 11 : 13} aria-hidden="true" />
      <span>{displayLabel}</span>
    </span>
  );
};
