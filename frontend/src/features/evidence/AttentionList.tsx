import type { Card, Overview } from '@/api/types/workspace';
import { EmptyState } from '@/components/ui/EmptyState';
import { needsAttention } from '@/lib/evidence';
import { CardTile } from './CardTile';

/** The properties whose evidence is old, unconfirmed or disputed, most urgent first. */
export function AttentionList({ overview, onOpen, limit = 6 }: { overview: Overview; onOpen: (card: Card) => void; limit?: number }) {
  const cards = overview.cards.filter(needsAttention).sort((a, b) => (b.age_seconds ?? Infinity) - (a.age_seconds ?? Infinity)).slice(0, limit);
  if (!cards.length) return <EmptyState title="Nothing flagged">No tracked property is out of date or disputed right now. That says nothing about safety.</EmptyState>;
  return <div className="stack">{cards.map(c => <CardTile key={`${c.entity_key}|${c.variable_key}|${c.scope_key}`} card={c} onOpen={onOpen} />)}</div>;
}
