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

function ChangeList({ since, pins }: { since: string; pins: string[] }) {
  const { incident_key } = useRequiredIncident();
  const { language } = useLanguage();
  const result = useAsync(signal => publicApi.changes(incident_key, since, language, pins.length ? pins : undefined, signal), [incident_key, since, language, pins.join(',')]);

  if (result.error) return <ErrorState message={result.error.message} onRetry={result.reload} />;
  if (!result.data) return <LoadingBlock label="Comparing with your last visit…" />;
  const { headline, changes, clamped, since: from, time_zone, translated } = result.data;
  return (
    <div className="stack">
      <p className="lede">{headline}</p>
      <p className="hint">
        Compared with what was known at {formatWhen(from, time_zone)}, {pins.length ? 'for your pinned places' : 'across the whole incident'}.
        {clamped && ' Your last visit was long ago, so the comparison starts at the earliest supported time.'}
      </p>
      <TranslationNote translated={translated} />
      <ul className="change-list">
        {changes.slice(0, SHOWN).map(change => (
          <li key={`${change.kind}-${change.id}`}>
            <Badge tone={KIND[change.kind].tone} small>{KIND[change.kind].label}</Badge>
            <span>{change.text}</span>
          </li>
        ))}
      </ul>
      {changes.length > SHOWN && <p className="hint">{changes.length - SHOWN} more not shown.</p>}
    </div>
  );
}

export function ChangesPanel({ view, pins }: { view: PublicView; pins: string[] }) {
  const { incident_key } = useRequiredIncident();
  const [seen, setSeen] = useStoredState<{ at: string } | null>(`signal-seen:${incident_key}`, null);
  const markSeen = () => setSeen({ at: view.now });

  return (
    <Panel eyebrow="SINCE YOU LAST LOOKED" title="What changed" actions={seen && <Button small onClick={markSeen}>Mark as seen</Button>}>
      {seen
        ? <ChangeList since={seen.at} pins={pins} />
        : (
          <EmptyState title="First visit to this incident" action={<Button variant="primary" onClick={markSeen}>Start tracking from now</Button>}>
            Next time you come back, only what has changed will be shown here. The only thing remembered is the time you last looked, and it stays on this device.
          </EmptyState>
        )}
    </Panel>
  );
}
