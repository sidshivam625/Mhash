// "Follow the evidence": every report behind one place-and-property, with the times kept apart (observed vs received),
// who published it, whether it was reviewed, and why it is shown as current or out of date.
import type { Card, Overview } from '@/api/types/workspace';
import { GeoMap } from '@/components/map/GeoMapLazy';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { ReviewBadge, StateBadge } from '@/components/badges';
import { freshnessToState } from '@/lib/freshness';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatDuration, formatWhen } from '@/lib/time';
import { useSession } from '@/state/SessionContext';

const BASIS_LABEL = { product_rule: 'a product rule', expert_assumption: 'an expert assumption', calibrated_estimate: 'a calibrated estimate' } as const;

export function EvidenceDrawer({ card, overview, onClose }: { card: Card | null; overview: Overview; onClose: () => void }) {
  const { bootstrap } = useSession();
  const reports = card ? overview.evidence.filter(e => e.entity_key === card.entity_key && e.variable_key === card.variable_key && e.scope_key === card.scope_key) : [];
  const at = (iso: string | null) => formatWhen(iso, overview.time_zone, overview.cutoff);

  return (
    <Dialog open={card !== null} onClose={onClose} placement="side"
      title={card ? `${card.name} · ${variableName(bootstrap, card.variable_key)}` : ''} subtitle={card?.scope_key || undefined}>
      {card && (
        <div className="stack">
          <div className="row">
            <StateBadge state={freshnessToState(card.freshness)} />
            <span className="hint">Age {formatDuration(card.age_seconds)} · {card.verified_origins} verified independent origin{card.verified_origins === 1 ? '' : 's'}</span>
          </div>
          {card.geometry && <GeoMap entities={overview.entities} cards={overview.cards} selected={card.entity_key} height={220} lockColour />}
          {card.rule && (
            <p className="hint">
              Out of date after {formatDuration(card.rule.max_age_seconds)}. That limit is {BASIS_LABEL[card.rule.threshold_basis]}, not a measured fact about this place. {card.rule.notes ?? ''}
            </p>
          )}
          {card.comparison && (
            <Notice tone="warn">
              {card.comparison.kind === 'possible_state_change'
                ? 'Different values were observed at different times. Conditions may have changed; this is not automatically a contradiction.'
                : 'Comparable observation intervals overlap and the reported values differ. Inspect both sources.'}
            </Notice>
          )}
          {reports.length === 0 && <EmptyState title="No eligible report">This property is tracked, but no report is available at this cutoff.</EmptyState>}
          {reports.map(report => (
            <article key={report.claim_id} className="report">
              <header className="row row--between">
                <strong>{report.source}</strong>
                <ReviewBadge state={report.review_state} small />
              </header>
              <p className="report__value">{evidenceValue(bootstrap, report)}</p>
              <dl className="times">
                <div><dt>Observed</dt><dd>{at(report.observed_end)}</dd></div>
                <div><dt>Received by this system</dt><dd>{at(report.scenario_received_at ?? report.ingested_at)}</dd></div>
              </dl>
              <p className="hint">Publisher: {report.publisher} · Claim {report.claim_id}</p>
              {report.note && <p className="report__note">{report.note}</p>}
              {report.declared_origin_key && <p className="hint">Declared upstream origin: {report.declared_origin_key}. A declaration does not verify independence.</p>}
              {report.source_url?.startsWith('https://') && <a href={report.source_url} target="_blank" rel="noopener noreferrer">Open registered source ↗</a>}
            </article>
          ))}
        </div>
      )}
    </Dialog>
  );
}
