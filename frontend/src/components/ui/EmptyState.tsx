import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title = 'Nothing here', children, action }: EmptyStateProps) {
  return (
    <div className="empty">
      <span className="empty__icon" aria-hidden><Inbox size={22} /></span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
