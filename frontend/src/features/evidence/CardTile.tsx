import type { Card } from '@/api/types/workspace';
import { StateBadge, DisagreementBadge } from '@/components/badges';
import { freshnessToState } from '@/lib/freshness';
import { evidenceValue, variableName } from '@/lib/evidence';
import { formatDuration } from '@/lib/time';
import { useSession } from '@/state/SessionContext';

/** One tracked property of one place: current value, how old it is, and whether sources differ. Clickable. */
export function CardTile({ card, onOpen }: { card: Card; onOpen: (card: Card) => void }) {
  const { bootstrap } = useSession();
  return (
    <button type="button" className="tile" onClick={() => onOpen(card)}>
      <span className="tile__head">
        <span className="tile__name">{card.name}</span>
        <StateBadge state={freshnessToState(card.freshness)} small />
      </span>
      <span className="tile__property">{variableName(bootstrap, card.variable_key)}{card.scope_key ? ` · ${card.scope_key}` : ''}</span>
      <span className="tile__value">{evidenceValue(bootstrap, card.current)}</span>
      <span className="tile__meta">
        {card.age_seconds === null ? 'Age unknown' : `Observed ${formatDuration(card.age_seconds)} before this view`} · {card.evidence_count} report{card.evidence_count === 1 ? '' : 's'}
      </span>
      {card.comparison && <span className="tile__flag"><DisagreementBadge kind={card.comparison.kind} />{card.comparison.pending && ' includes unreviewed evidence'}</span>}
      {card.expired && <span className="tile__flag">Source validity has expired. This does not establish an all-clear.</span>}
    </button>
  );
}
