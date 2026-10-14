import React from 'react';
import { ShieldAlert } from 'lucide-react';

export const SecurityNoticeBanner: React.FC = () => {
  return (
    <div
      style={{
        backgroundColor: '#fffbeb',
        borderBottom: '1px solid #fef3c7',
        color: '#92400e',
        fontSize: 'var(--font-size-xs)',
        padding: '6px var(--space-4)',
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
