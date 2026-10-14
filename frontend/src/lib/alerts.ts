// My places: decide what is worth a notification. The rule is deliberately narrow so alerts stay rare and mean
// something. An alert is raised only when, for a pinned item:
//   1. its reported value changed,
//   2. its report crossed the freshness limit,
//   3. its report expired, or
//   4. sources began to disagree.
// A newer report with the SAME value is not an alert, and the first sighting only sets the baseline. All state lives
// on the device; the server never learns which places are pinned.
import type { PublicItem } from '@/api/types/public';

export type AlertKind = 'changed' | 'went_stale' | 'expired' | 'conflict';

export interface Alert {
  id: string;
  kind: AlertKind;
  title: string;
  text: string;
}

/** What we remember about an item between visits. */
export interface ItemMemory {
  raw: string | number | null;
  claim: number | null;
  expired: boolean;
  conflict: boolean;
  /** True once we have already alerted that this report went stale. Reset when a new report arrives. */
  staleAlerted: boolean;
  staleAt: string | null;
}
export type Memory = Record<string, ItemMemory>;

type Observed = Pick<PublicItem, 'id' | 'name' | 'variable_name' | 'value' | 'raw_value' | 'claim_id' | 'state' | 'expired' | 'stale_at'> & {
  conflict: unknown;
};

const words = (value: string | number | null) => (value === null ? 'unknown' : String(value).replaceAll('_', ' '));

function remember(item: Observed): ItemMemory {
  return {
    raw: item.raw_value ?? null, claim: item.claim_id ?? null, expired: item.expired, conflict: Boolean(item.conflict),
    staleAlerted: item.state === 'stale', staleAt: item.stale_at ?? null
  };
}

export function decideAlerts(previous: Memory, items: Observed[], nowMs: number): { alerts: Alert[]; next: Memory } {
  const alerts: Alert[] = [], next: Memory = {};
  for (const item of items) {
    const was = previous[item.id], now = remember(item);
    if (was) {
      const sameReport = was.claim === now.claim;
      if (!sameReport && was.raw !== now.raw && now.raw !== null) {
        alerts.push({ id: item.id, kind: 'changed', title: item.name, text: `${item.variable_name} changed: was ${words(was.raw)}, now ${item.value}.` });
        now.staleAlerted = false;
      } else if (!sameReport) {
        now.staleAlerted = false;                  // a fresh report of the same value silently restarts the staleness clock
      } else {
        const pastLimit = item.state === 'stale' || (now.staleAt !== null && Date.parse(now.staleAt) <= nowMs);
        if (pastLimit && !was.staleAlerted) {
          alerts.push({ id: item.id, kind: 'went_stale', title: item.name, text: `${item.variable_name} (${item.value}) has passed its freshness limit. Nothing newer has been reported.` });
          now.staleAlerted = true;
        } else now.staleAlerted = was.staleAlerted;
      }
      if (now.expired && !was.expired) alerts.push({ id: item.id, kind: 'expired', title: item.name, text: `The ${item.variable_name} report has expired.` });
      if (now.conflict && !was.conflict) alerts.push({ id: item.id, kind: 'conflict', title: item.name, text: `Sources now disagree about ${item.variable_name}.` });
    }
    next[item.id] = now;
  }
  return { alerts, next };
}

/** When the page should re-check by itself even if the server is quiet: the earliest upcoming staleness crossing. */
export function nextStaleAt(items: Pick<PublicItem, 'stale_at'>[], nowMs: number): number | null {
  const upcoming = items.map(i => (i.stale_at ? Date.parse(i.stale_at) : NaN)).filter(t => Number.isFinite(t) && t > nowMs);
  return upcoming.length ? Math.min(...upcoming) : null;
}
