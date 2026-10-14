import React from 'react';
import { X, Info, CheckCircle2, AlertTriangle } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning';
  title?: string;
  message: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onClose }) => {
  if (!toast) return null;

  const Icon = toast.type === 'success' ? CheckCircle2 : toast.type === 'warning' ? AlertTriangle : Info;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 'var(--space-6)',
        right: 'var(--space-6)',
        zIndex: 1000,
        backgroundColor: 'var(--color-navy-950)',
        color: '#ffffff',
        padding: 'var(--space-3) var(--space-4)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-xl)',
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        maxWidth: '420px',
        border: '1px solid var(--color-navy-700)',
        animation: 'slideUp 200ms ease-out'
      }}
      role="status"
    >
      <Icon size={18} style={{ color: 'var(--color-accent-teal)', flexShrink: 0 }} />
      <div style={{ flex: 1, fontSize: 'var(--font-size-sm)' }}>
        {toast.title && <div style={{ fontWeight: 'var(--font-weight-bold)', marginBottom: '2px' }}>{toast.title}</div>}
        <div>{toast.message}</div>
      </div>
      <button
        onClick={onClose}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--color-text-inverse-muted)',
          cursor: 'pointer',
          padding: '4px',
          display: 'grid',
          placeItems: 'center'
        }}
        aria-label="Dismiss notification"
      >
        <X size={16} />
      </button>
      <style>{`
        @keyframes slideUp {
          from { transform: translateY(12px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
    </div>
  );
};
