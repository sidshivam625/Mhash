import { CircleAlert, RotateCcw } from 'lucide-react';
import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ title = 'Could not load this', message, onRetry }: ErrorStateProps) {
  return (
    <div className="error-state" role="alert">
      <CircleAlert size={26} aria-hidden />
      <h3>{title}</h3>
      <p>{message}</p>
      {onRetry && <Button onClick={onRetry}><RotateCcw size={14} aria-hidden /> Try again</Button>}
    </div>
  );
}
