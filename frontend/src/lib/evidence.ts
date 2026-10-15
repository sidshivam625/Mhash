// Turning API evidence into display text and small summaries.
import type { Bootstrap, Card, Evidence, Variable } from '@/api/types/workspace';
import type { ItemState } from '@/api/types/public';
import { freshnessToState } from './freshness';

/** "%" attaches to the number, "#" (a plain count) is dropped, anything else follows after a space. */
const unitSuffix = (unit: string | null | undefined) => (!unit || unit === '#' ? '' : unit === '%' ? '%' : ` ${unit}`);
const words = (text: string) => text.replaceAll('_', ' ');

export function variableOf(bootstrap: Bootstrap, key: string): Variable | undefined {
  return bootstrap.variables.find(v => v.variable_key === key);
}

export function variableName(bootstrap: Bootstrap, key: string): string {
  return variableOf(bootstrap, key)?.display_name ?? words(key);
}

/** "blocked", "120 spaces", "3.2 m"; "No confirmed report" when there is nothing to show. */
export function evidenceValue(bootstrap: Bootstrap, evidence: Pick<Evidence, 'value_text' | 'value_num' | 'unit_key'> | null | undefined): string {
  if (!evidence) return 'No confirmed report';
  if (evidence.value_text !== null) return words(evidence.value_text);
  const unit = bootstrap.units.find(u => u.unit_key === evidence.unit_key)?.symbol ?? evidence.unit_key;
  return `${evidence.value_num}${unitSuffix(unit)}`;
}

export const entityTypeLabel = (bootstrap: Bootstrap, type: string): string =>
  bootstrap.entity_types.find(t => t.entity_type === type)?.description ?? words(type);

/** Cards that need a second look: out of date, unconfirmed, time unknown, or reports that differ. */
export function needsAttention(card: Card): boolean {
  return ['stale', 'unconfirmed', 'unknown_time'].includes(card.freshness) || card.comparison !== null;
}

const SEVERITY: ItemState[] = ['stale', 'unconfirmed', 'unknown_time', 'no_rule', 'no_report', 'fresh'];

/** The least reassuring state of each place, so the map can show where attention is needed. */
export function worstStateByEntity(cards: Card[]): Record<string, ItemState> {
  const worst: Record<string, ItemState> = {};
  for (const card of cards) {
    const state = freshnessToState(card.freshness);
    const current = worst[card.entity_key];
    if (!current || SEVERITY.indexOf(state) < SEVERITY.indexOf(current)) worst[card.entity_key] = state;
  }
  return worst;
}
