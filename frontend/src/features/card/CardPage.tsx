// The page a share card's QR code opens: the card as it was made, and what has changed since. It is reachable
// without the rest of the app, so it works for someone who only ever received an image.
import { Link, useParams } from 'react-router-dom';
import { publicApi } from '@/api/publicApi';
import { Notice } from '@/components/ui/Notice';
import { DataTable } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Panel } from '@/components/ui/Panel';
import { TranslationNote } from '@/features/public/foryou/TranslationNote';
import { useAsync } from '@/hooks/useAsync';
import { formatWhen } from '@/lib/time';
import { useLanguage } from '@/state/LanguageContext';

export function CardPage() {
  const { code = '' } = useParams();
  const { language } = useLanguage();
  const card = useAsync(signal => publicApi.card(code, language, signal), [code, language]);

  if (card.error) return <ErrorState title="This card could not be found" message={card.error.message} onRetry={card.reload} />;
  if (!card.data) return <LoadingBlock label="Checking this card against now…" />;
  const { incident, status, items, time_zone, now, as_of, stale_by } = card.data;
  const when = (iso: string | null) => formatWhen(iso, time_zone, now);

  return (
    <div className="card-page stack stack--lg">
      <header>
        <p className="eyebrow">A SHARED CARD, CHECKED AGAINST NOW</p>
        <h1>{incident.name}</h1>
        <p className="hint">Card {card.data.code} · made {when(as_of)}{stale_by ? ` · expected to be out of date by about ${when(stale_by)}` : ''} · now {when(now)}</p>
      </header>

      <Notice tone={status.state === 'unchanged' ? 'ok' : 'warn'} title={status.state === 'changed' ? 'This card is out of step with now' : undefined}>{status.headline}</Notice>
      <TranslationNote translated={status.translated} />

      {status.changed.length > 0 && (
        <Panel title="What has changed since">
          <ul className="plain-list">{status.changed.map(change => <li key={change.id}>{change.text}</li>)}</ul>
        </Panel>
      )}

      <Panel title="What the card said">
        <DataTable rows={items} rowKey={i => i.id} columns={[
          { header: 'Place', render: i => i.name },
          { header: 'Said', render: i => `${i.variable_name}: ${i.value}` },
          { header: 'Reported', render: i => when(i.observed_end) }
        ]} />
      </Panel>

      <p><Link className="btn btn--primary" to={`/for-you?incident=${encodeURIComponent(incident.incident_key)}`}>Open the live picture →</Link></p>
      <p className="hint">A card is a snapshot. It cannot update itself, which is why it says when it will probably be out of date. It does not establish safety.</p>
    </div>
  );
}
