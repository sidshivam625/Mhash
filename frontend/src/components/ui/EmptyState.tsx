import React from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title?: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title = 'No items found',
  description,
  actionText,
  onAction
}) => {
  return (
    <div
      style={{
        padding: 'var(--space-8) var(--space-4)',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-2)'
      }}
    >
      <div
        style={{
          width: '44px',
          height: '44px',
          borderRadius: 'var(--radius-full)',
          backgroundColor: 'var(--color-bg-surface-muted)',
          display: 'grid',
          placeItems: 'center',
          color: 'var(--color-text-muted)',
          marginBottom: 'var(--space-1)'
        }}
      >
        <Inbox size={22} />
      </div>
      <h3 style={{ fontSize: 'var(--font-size-md)', color: 'var(--color-text-primary)' }}>{title}</h3>
      <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-muted)', maxWidth: '420px' }}>
        {description}
      </p>
      {actionText && onAction && (
        <button
          className="btn btn-primary"
          onClick={onAction}
          style={{ marginTop: 'var(--space-3)' }}
        >
          {actionText}
        </button>
      )}
    </div>
  );
};
