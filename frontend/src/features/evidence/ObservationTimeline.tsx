import type { Overview } from '@/api/types/workspace';
import { evidenceValue } from '@/lib/evidence';
import { formatWhen } from '@/lib/time';
import { useSession } from '@/state/SessionContext';

const SHOWN = 20;

/** Observation → receipt for the newest reports. The gap between the two is the delivery delay. */
export function ObservationTimeline({ overview }: { overview: Overview }) {
  const { bootstrap } = useSession();
  const rows = overview.evidence
    .filter(e => e.observed_end)
    .slice(0, SHOWN)
    .map(e => ({ e, observed: Date.parse(e.observed_end!), received: Date.parse(e.scenario_received_at ?? e.ingested_at) }));
  if (!rows.length) return <p className="hint">No dated reports in this window.</p>;

  const min = Math.min(...rows.flatMap(r => [r.observed, r.received])), max = Math.max(...rows.flatMap(r => [r.observed, r.received]));
  const span = max - min || 1;
  const pct = (t: number) => `${((t - min) / span) * 96}%`;

  return (
    <div className="timeline">
      {rows.map(({ e, observed, received }) => (
        <div key={e.claim_id} className="timeline__row">
          <span className="timeline__label">{e.name} · {evidenceValue(bootstrap, e)}</span>
          <span className="timeline__track">
            <span className="timeline__bar" style={{ left: pct(observed), width: `${Math.max(0, ((received - observed) / span) * 96)}%` }} />
            <span className="timeline__dot" style={{ left: pct(received) }} />
          </span>
        </div>
      ))}
      <div className="timeline__axis">
        <span>{formatWhen(new Date(min).toISOString(), overview.time_zone, overview.cutoff)}</span>
        <span>{formatWhen(new Date(max).toISOString(), overview.time_zone, overview.cutoff)}</span>
      </div>
    </div>
  );
}
