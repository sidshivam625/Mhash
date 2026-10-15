// silenceCard: "No one has reported on Bridge Road since 06:40." Silence is information only when we say why it is
// silent: a feed that stopped is a different fact from a place nobody has written about, and neither is "all clear".
import { publicApi } from '@/api/publicApi';
import type { SilenceCause } from '@/api/types/public';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { useReport } from '@/state/ReportContext';
import { TranslationNote } from './TranslationNote';

const CAUSE: Record<SilenceCause, { label: string; tone: Tone }> = {
  source_down: { label: 'Feed went quiet', tone: 'bad' },
  nothing_reported: { label: 'Nobody has reported', tone: 'warn' },
  never_reported: { label: 'Never reported', tone: 'neutral' }
};
const SHOWN = 8;

export function SilencePanel() {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const { openReport } = useReport();
  const result = useAsync(signal => publicApi.silence(incident_key, language, signal), [incident_key, language]);

  if (result.error) return <Panel title={t('Places nobody is reporting on')}><ErrorState message={result.error.message} onRetry={result.reload} /></Panel>;
  const data = result.data;
  const quietFeeds = data?.feeds.filter(f => f.status !== 'active') ?? [];

  return (
    <Panel eyebrow={t('WHERE IT IS QUIET')} title={t('Places nobody is reporting on')}
      subtitle={t('Silence is not good news. A place can be quiet because nothing is happening, because nobody is looking, or because a feed stopped.')}>
      {!data ? <LoadingBlock /> : (
        <div className="stack">
          {quietFeeds.length > 0 && (
            <Notice tone="error" title={t('Feeds that have gone quiet')}>
              {quietFeeds.map(f => `${f.source} (${t('last report')} ${formatWhen(f.last_received_at, data.time_zone, data.now)})`).join('; ')}
            </Notice>
          )}
          {!data.silent.length && <EmptyState title={t('Nothing unusually quiet')}>{t('No place is unusually silent right now.')}</EmptyState>}
          <ul className="silence-list">
            {data.silent.slice(0, SHOWN).map(place => (
              <li key={place.id}>
                <Badge tone={CAUSE[place.cause].tone} small>{t(CAUSE[place.cause].label as Parameters<typeof t>[0])}</Badge>
                <p>{place.text}</p>
                {place.contribute && <Button small onClick={() => openReport(place.contribute ?? {})}>{t('Add what you can see')}</Button>}
              </li>
            ))}
          </ul>
          {data.total > SHOWN && <p className="hint">{t('{count} more not shown.', { count: data.total - SHOWN })}</p>}
          <TranslationNote translated={data.translated} />
        </div>
      )}
    </Panel>
  );
}
