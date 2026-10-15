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
  const { language } = useLanguage();
  const result = useAsync(signal => publicApi.changes(incident_key, since, language, pins.length ? pins : undefined, signal), [incident_key, since, language, pins.join(',')]);

  if (result.error) return <ErrorState message={result.error.message} onRetry={result.reload} />;
  if (!result.data) return <LoadingBlock label="Comparing with your last visit…" />;
  const { changes, unchanged, clamped, since: from, now, time_zone, translated } = result.data;
  const scope = pins.length ? `${pins.length} followed ${pins.length === 1 ? 'place' : 'places'}` : `the whole ${incidentName} incident`;
  return (
    <div className="stack">
      <div className="change-scope">
        <div><span className="eyebrow">SCOPE</span><strong>{scope}</strong></div>
        <div><span className="eyebrow">EARLIER KNOWLEDGE</span><strong>{formatWhen(from, time_zone)}</strong></div>
        <div><span className="eyebrow">KNOWLEDGE NOW</span><strong>{formatWhen(now, time_zone)}</strong></div>
      </div>
      <p className="hint">This compares the reports known at those two times. An old report can become out of date even if its value has not changed. {clamped && 'The earlier time was limited to the supported comparison window.'}</p>
      <p className="lede">{changes.length ? `${changes.length} ${changes.length === 1 ? 'update' : 'updates'} found` : 'No updates found in this comparison'}</p>
      <TranslationNote translated={translated} />
      <ul className="change-list">
        {changes.slice(0, SHOWN).map(change => (
          <li key={`${change.kind}-${change.id}`} className="change-card">
            <div className="change-card__head">
              <Badge tone={KIND[change.kind].tone} small>{KIND[change.kind].label}</Badge>
              <strong>{change.name}</strong><span className="hint">{change.variable_name}</span>
            </div>
            <div className="change-card__comparison">
              <div><span className="eyebrow">EARLIER</span><strong>{change.was ?? 'No accepted value'}</strong>
                <span>{comparisonStatus(change, 'before')}{change.was_observed_end && ` · observed ${formatWhen(change.was_observed_end, time_zone, now)}`}</span></div>
              <div><span className="eyebrow">NOW</span><strong>{change.now ?? 'No accepted value'}</strong>
                <span>{comparisonStatus(change, 'now')}{change.observed_end && ` · observed ${formatWhen(change.observed_end, time_zone, now)}`}</span></div>
            </div>
            <details><summary>Why this appears</summary><p className="hint">{change.text}</p></details>
          </li>
        ))}
      </ul>
      {changes.length > SHOWN && <p className="hint">Showing the first {SHOWN} updates. {changes.length - SHOWN} more are not shown here.</p>}
      <details><summary>How is this counted?</summary><p className="hint">{unchanged} other tracked properties had no update under the comparison rules. Each property gets one primary update label; its evidence status can show additional issues. A new report with the same value counts as a reconfirmation. This is about available evidence, not whether conditions are safe.</p></details>
    </div>
  );
}

export function ChangesPanel({ view, pins }: { view: PublicView; pins: string[] }) {
  const { incident_key } = useRequiredIncident();
  const [seen, setSeen] = useStoredState<{ at: string } | null>(`signal-seen:${incident_key}`, null);
  const markSeen = () => setSeen({ at: view.now });

  return (
    <Panel eyebrow="STEP 2 · COMPARE THE EVIDENCE" title="What changed since your last check?" actions={seen && <Button small onClick={markSeen}>Start a new comparison now</Button>}>
      {seen
        ? <ChangeList since={seen.at} pins={pins} incidentName={view.incident.name} />
        : (
          <EmptyState title="No earlier check to compare" action={<Button variant="primary" onClick={markSeen}>Start comparing from now</Button>}>
            This browser will remember this starting time. On your next visit, we will compare what was known then with what is known now.
          </EmptyState>
        )}
    </Panel>
  );
}
