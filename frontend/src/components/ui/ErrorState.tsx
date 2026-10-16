import { CircleAlert, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import { useUiText } from '@/state/LanguageContext';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ title = 'Could not load this', message, onRetry }: ErrorStateProps) {
  const t = useUiText();
  return (
    <div className="error-state" role="alert">
      <CircleAlert size={26} aria-hidden />
      <h3>{title === 'Could not load this' ? t('Could not load this') : title}</h3>
      <p>{message}</p>
      {onRetry && <Button onClick={onRetry}><RotateCcw size={14} aria-hidden /> {t('Try again')}</Button>}
    </div>
  );
}
