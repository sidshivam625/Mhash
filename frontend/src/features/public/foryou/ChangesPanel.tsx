// whatChangedSince: when you come back, only what changed. The server rebuilds what was known at your last visit, so
// nothing needs to be stored on the device except the time you last looked.
import { publicApi } from '@/api/publicApi';
import type { ChangeKind, PublicView } from '@/api/types/public';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { useStoredState } from '@/hooks/useStoredState';
import { comparisonStatus } from '@/lib/changeComparison';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { TranslationNote } from './TranslationNote';

const KIND: Record<ChangeKind, { label: string; tone: Tone }> = {
  changed: { label: 'Changed', tone: 'bad' },
  conflict: { label: 'Disputed', tone: 'bad' },
  expired: { label: 'Expired', tone: 'warn' },
  went_stale: { label: 'Out of date', tone: 'warn' },
  new: { label: 'New', tone: 'ok' },
  reconfirmed: { label: 'Re-confirmed', tone: 'ok' }
};
const SHOWN = 12;

function ChangeList({ since, pins, incidentName }: { since: string; pins: string[]; incidentName: string }) {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const result = useAsync(signal => publicApi.changes(incident_key, since, language, pins.length ? pins : undefined, signal), [incident_key, since, language, pins.join(',')]);

  if (result.error) return <ErrorState message={result.error.message} onRetry={result.reload} />;
  if (!result.data) return <LoadingBlock label={t('Comparing with your last visit…')} />;
  const { changes, unchanged, clamped, since: from, now, time_zone, translated } = result.data;
  const scope = pins.length ? t(pins.length === 1 ? '{count} followed place' : '{count} followed places', { count: pins.length }) : t('the whole {incident} incident', { incident: incidentName });
  return (
    <div className="stack">
      <div className="change-scope">
        <div><span className="eyebrow">{t('SCOPE')}</span><strong>{scope}</strong></div>
        <div><span className="eyebrow">{t('EARLIER KNOWLEDGE')}</span><strong>{formatWhen(from, time_zone)}</strong></div>
        <div><span className="eyebrow">{t('KNOWLEDGE NOW')}</span><strong>{formatWhen(now, time_zone)}</strong></div>
      </div>
      <p className="hint">{t('This compares the reports known at those two times. An old report can become out of date even if its value has not changed.')} {clamped && t('The earlier time was limited to the supported comparison window.')}</p>
      <p className="lede">{changes.length ? t(changes.length === 1 ? '{count} update found' : '{count} updates found', { count: changes.length }) : t('No updates found in this comparison')}</p>
      <TranslationNote translated={translated} />
      <ul className="change-list">
        {changes.slice(0, SHOWN).map(change => (
          <li key={`${change.kind}-${change.id}`} className="change-card">
            <div className="change-card__head">
              <Badge tone={KIND[change.kind].tone} small>{t(KIND[change.kind].label as Parameters<typeof t>[0])}</Badge>
              <strong>{change.name}</strong><span className="hint">{change.variable_name}</span>
            </div>
            <div className="change-card__comparison">
              <div><span className="eyebrow">{t('EARLIER')}</span><strong>{change.was ?? t('No accepted value')}</strong>
                <span>{comparisonStatus(change, 'before')}{change.was_observed_end && ` · ${t('observed')} ${formatWhen(change.was_observed_end, time_zone, now)}`}</span></div>
              <div><span className="eyebrow">{t('NOW')}</span><strong>{change.now ?? t('No accepted value')}</strong>
                <span>{comparisonStatus(change, 'now')}{change.observed_end && ` · ${t('observed')} ${formatWhen(change.observed_end, time_zone, now)}`}</span></div>
            </div>
            <details><summary>{t('Why this appears')}</summary><p className="hint">{change.text}</p></details>
          </li>
        ))}
      </ul>
      {changes.length > SHOWN && <p className="hint">{t('Showing the first {shown} updates. {more} more are not shown here.', { shown: SHOWN, more: changes.length - SHOWN })}</p>}
      <details><summary>{t('How is this counted?')}</summary><p className="hint">{t('{count} other tracked properties had no update under the comparison rules. Each property gets one primary update label; its evidence status can show additional issues. A new report with the same value counts as a reconfirmation. This is about available evidence, not whether conditions are safe.', { count: unchanged })}</p></details>
    </div>
  );
}

export function ChangesPanel({ view, pins }: { view: PublicView; pins: string[] }) {
  const { t } = useLanguage();
  const { incident_key } = useRequiredIncident();
  const [seen, setSeen] = useStoredState<{ at: string } | null>(`signal-seen:${incident_key}`, null);
  const markSeen = () => setSeen({ at: view.now });

  return (
    <Panel eyebrow={t('STEP 2 · COMPARE THE EVIDENCE')} title={t('What changed since your last check?')} actions={seen && <Button small onClick={markSeen}>{t('Start a new comparison now')}</Button>}>
      {seen
        ? <ChangeList since={seen.at} pins={pins} incidentName={view.incident.name} />
        : (
          <EmptyState title={t('No earlier check to compare')} action={<Button variant="primary" onClick={markSeen}>{t('Start comparing from now')}</Button>}>
            {t('This browser will remember this starting time. On your next visit, we will compare what was known then with what is known now.')}
          </EmptyState>
        )}
    </Panel>
  );
}
