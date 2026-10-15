import React from 'react';
import { ShieldAlert } from 'lucide-react';

export const SecurityNoticeBanner: React.FC = () => {
  return (
    <div
      style={{
        backgroundColor: 'var(--status-ageing-bg)',
        borderBottom: '1px solid var(--status-ageing-border)',
        color: 'var(--status-ageing-text)',
        fontSize: '11px',
        padding: '5px var(--space-4)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-2)',
        textAlign: 'center'
      }}
      role="alert"
    >
      <ShieldAlert size={14} style={{ color: '#d97706', flexShrink: 0 }} />
      <span>
        <strong>DEMO ENVIRONMENT & ROLE PREVIEW ONLY:</strong> Client-side role selection does not enforce authorization. In production, access control, assignment validation, and mutation boundaries must be authorized server-side.
      </span>
    </div>
  );
};
