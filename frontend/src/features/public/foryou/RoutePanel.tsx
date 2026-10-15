// routeShelfLife: for a trip to a shelter, how old is the newest evidence on each road it relies on? It reports
// evidence age and closures. It never says a route is safe, and says how much of the route it has no roads for.
import { useState } from 'react';
import { publicApi } from '@/api/publicApi';
import type { RouteResult } from '@/api/types/public';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { ErrorState } from '@/components/ui/ErrorState';
import { Field } from '@/components/ui/Field';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { formatAgo, formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useLanguage } from '@/state/LanguageContext';
import { TranslationNote } from './TranslationNote';

const SEGMENT_TONE: Record<RouteResult['segments'][number]['status'], Tone> = { open: 'ok', restricted: 'warn', closed: 'bad', other: 'neutral', no_report: 'neutral' };
const SEGMENT_LABEL = { open: 'Reported open', restricted: 'Restricted', closed: 'Reported closed', other: 'Reported', no_report: 'No report' } as const;

function RouteResultView({ route }: { route: RouteResult }) {
  const { t } = useLanguage();
  return (
    <div className="stack">
      <h3>{route.from} → {route.to}</h3>
      {route.fallback && <p className="hint">{route.fallback}</p>}
      <ul className="plain-list">{route.lines.map(line => <li key={line}>{line}</li>)}</ul>
      {route.destination.length > 0 && (
        <>
          <h4>{t('The shelter')}</h4>
          <ul className="plain-list">{route.destination.map(d => <li key={d.text}>{d.text}</li>)}</ul>
        </>
      )}
      <DataTable rows={route.segments} rowKey={s => s.entity_key} columns={[
        { header: t('Road'), render: s => s.name },
        { header: t('Newest report'), render: s => <Badge tone={SEGMENT_TONE[s.status]} small>{s.status === 'other' ? t('Reported') : t(SEGMENT_LABEL[s.status])}</Badge> },
        { header: t('Reported'), render: s => (s.observed_end ? formatWhen(s.observed_end, route.time_zone, route.now) : '—') },
        { header: t('Age'), render: s => (s.age_seconds === null ? '—' : formatAgo(s.age_seconds)) }
      ]} />
      <p className="hint">{route.note}</p>
      <TranslationNote translated={route.translated} />
    </div>
  );
}

export function RoutePanel() {
  const { incident_key } = useRequiredIncident();
  const { language, t } = useLanguage();
  const options = useAsync(signal => publicApi.routeOptions(incident_key, signal), [incident_key]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [request, setRequest] = useState<{ from: string; to: string } | null>(null);
  const route = useAsync(async () => (request ? publicApi.route(incident_key, request.from, request.to, language) : null), [incident_key, request?.from, request?.to, language]);

  if (options.error) return <Panel title={t('Route to a shelter')}><ErrorState message={options.error.message} onRetry={options.reload} /></Panel>;
  const choices = options.data?.options;
  const start = from || choices?.from[0]?.entity_key || '', destination = to || choices?.to[0]?.entity_key || '';

  return (
    <Panel eyebrow={t('ROUTE TO A SHELTER')} title={t('How old is the evidence on the way?')}>
      {!choices ? <LoadingBlock /> : !choices.from.length || !choices.to.length
        ? <p className="hint">{t('This incident has no zones and shelters to route between.')}</p>
        : (
          <div className="stack">
            <div className="grid-2">
              <Field label={t('From')}><select className="select" value={start} onChange={e => setFrom(e.target.value)}>{choices.from.map(o => <option key={o.entity_key} value={o.entity_key}>{o.name}</option>)}</select></Field>
              <Field label={t('To')}><select className="select" value={destination} onChange={e => setTo(e.target.value)}>{choices.to.map(o => <option key={o.entity_key} value={o.entity_key}>{o.name}</option>)}</select></Field>
            </div>
            <div><Button variant="primary" onClick={() => setRequest({ from: start, to: destination })}>{t('Check this route')}</Button></div>
            {request && route.loading && !route.data && <LoadingBlock label={t('Checking the roads…')} />}
            {route.error && <ErrorState message={route.error.message} onRetry={route.reload} />}
            {route.data && <RouteResultView route={route.data} />}
          </div>
        )}
    </Panel>
  );
}
