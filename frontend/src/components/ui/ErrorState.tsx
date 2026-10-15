import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to load data',
  message,
  onRetry
}) => {
  return (
    <div
      style={{
        padding: 'var(--space-6) var(--space-4)',
        border: '1px solid var(--status-contested-border)',
        borderRadius: 'var(--radius-lg)',
        backgroundColor: 'var(--status-contested-bg)',
        color: 'var(--status-contested-text)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 'var(--space-2)'
      }}
      role="alert"
    >
      <AlertCircle size={28} />
      <h3 style={{ fontSize: 'var(--font-size-md)', fontWeight: 'var(--font-weight-bold)' }}>{title}</h3>
      <p style={{ fontSize: 'var(--font-size-sm)', maxWidth: '460px' }}>{message}</p>
      {onRetry && (
        <button
          className="btn"
          onClick={onRetry}
          style={{
            marginTop: 'var(--space-2)',
            backgroundColor: '#ffffff',
            borderColor: 'var(--status-contested-border)',
            color: 'var(--status-contested-text)'
          }}
        >
          <RotateCcw size={14} />
          <span>Retry Operation</span>
        </button>
      )}
    </div>
  );
};
