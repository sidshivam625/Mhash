import { useUiText } from '@/state/LanguageContext';
export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  const t = useUiText();
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="loading__spinner" aria-hidden />
      <span>{label === 'Loading…' ? t('Loading…') : label}</span>
    </div>
  );
}
