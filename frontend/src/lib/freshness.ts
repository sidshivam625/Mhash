import type { Freshness } from '@/api/types/workspace';
import type { ItemState } from '@/api/types/public';

/** The workspace API and the public API name the same evidence states slightly differently. */
export function freshnessToState(freshness: Freshness): ItemState {
  return ({ recent: 'fresh', stale: 'stale', missing: 'no_report', unconfirmed: 'unconfirmed', unknown_time: 'unknown_time', no_rule: 'no_rule' } as const)[freshness];
}
