import type { ChangeEntry, ItemState } from '@/api/types/public';

const STATE_LABEL: Record<ItemState, string> = {
  fresh: 'Within freshness limit',
  stale: 'Past freshness limit',
  unconfirmed: 'Awaiting review',
  unknown_time: 'Observation time unknown',
  no_report: 'No report',
  no_rule: 'No freshness rule'
};

/** Keep a value change, a freshness crossing, an expiry and a dispute visibly distinct. */
export function comparisonStatus(change: ChangeEntry, side: 'before' | 'now'): string {
  const disputed = side === 'before' ? change.was_disputed : change.disputed;
  const expired = side === 'before' ? change.was_expired : change.expired;
  const state = side === 'before' ? change.was_state : change.state;
  const labels = [disputed && 'Sources disputed', expired && 'Report expired', state && STATE_LABEL[state]].filter(Boolean);
  return labels.length ? labels.join(' · ') : 'Not tracked then';
}
