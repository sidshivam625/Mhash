import { publicApi } from '@/api/publicApi';
import type { PublicItem } from '@/api/types/public';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { useAsync } from '@/hooks/useAsync';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { TranslationNote } from './TranslationNote';

function ExplainBody({ item }: { item: PublicItem }) {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const result = useAsync(() => publicApi.explain(incident_key, item, language), [incident_key, item.id, language]);

  if (result.error) return <ErrorState message={result.error.message} onRetry={result.reload} />;
  if (!result.data) return <LoadingBlock label={t('Reading the evidence…')} />;
  const { text, mode, fallback_reason, facts, translated } = result.data;
  return (
    <div className="stack">
      <p className="lede">{text}</p>
      <Notice tone="info">
        {mode === 'ai'
          ? t('Wording by an AI model, checked against the facts below. The facts are computed from the evidence, not by the model.')
          : `${t('Fixed wording built directly from the evidence')}${fallback_reason ? ` (${fallback_reason})` : ''}.`}
      </Notice>
      <TranslationNote translated={translated} />
      <h3>{t('The facts')}</h3>
      <ol className="facts">{facts.map(fact => <li key={fact}>{fact}</li>)}</ol>
    </div>
  );
}

export function ExplainDialog({ item, onClose }: { item: PublicItem | null; onClose: () => void }) {
  const { t } = useLanguage();
  return (
    <Dialog open={item !== null} onClose={onClose} title={item ? `${item.name} · ${item.variable_name}` : ''} subtitle={t('Why this is shown the way it is')} placement="side">
      {item && <ExplainBody item={item} />}
    </Dialog>
  );
}
