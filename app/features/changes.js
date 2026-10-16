// whatChangedSince: compare what was KNOWN at an earlier time with what is known now, and report only the
// differences. Pure functions; the caller supplies two item lists built from snapshots at two cutoffs.
import { fmtWhen, agoText } from './time.js';

const KIND_ORDER = ['changed', 'conflict', 'expired', 'went_stale', 'new', 'reconfirmed'];
const present = i => i && ['fresh', 'stale', 'no_rule'].includes(i.state);

function numericallyDifferent(a, b, minPct) {
  if (typeof a !== 'number' || typeof b !== 'number') return a !== b;
  if (a === b) return false;
  const base = Math.max(Math.abs(a), Math.abs(b));
  return base === 0 ? false : (Math.abs(a - b) / base) * 100 >= minPct;
}

export function diffItems(before, after, { tz = 'UTC', nowMs, numericMinPct = 2 } = {}) {
  const prev = new Map(before.map(i => [i.id, i]));
  const changes = [];
  let unchanged = 0;
  const when = i => fmtWhen(Date.parse(i.observed_end), tz, nowMs);
  for (const now of after) {
    const was = prev.get(now.id);
    const add = (kind, text) => changes.push({ kind, id: now.id, entity_key: now.entity_key, name: now.name, variable_key: now.variable_key,
      variable_name: now.variable_name, was: was?.value ?? null, was_state: was?.state ?? null,
      was_observed_end: was?.observed_end ?? null, was_expired: !!was?.expired,
      was_disputed: was?.conflict?.kind === 'disagreement', now: now.value,
      observed_end: now.observed_end, state: now.state, expired: !!now.expired,
      disputed: now.conflict?.kind === 'disagreement', text });
    if (present(now) && !present(was)) {
      add('new', `${now.name}: first report of ${now.variable_name}: ${now.value} (${when(now)}).`);
    } else if (present(now) && present(was) && numericallyDifferent(was.raw_value, now.raw_value, numericMinPct)) {
      add('changed', `${now.name}: ${now.variable_name} was ${was.value} (${when(was)}), now ${now.value} (${when(now)}).`);
    } else if (now.expired && !was?.expired) {
      add('expired', `${now.name}: the ${now.variable_name} report has expired (${now.value}, ${when(now)}). It no longer applies.`);
    } else if (now.state === 'stale' && was?.state === 'fresh') {
      add('went_stale', `${now.name}: ${now.variable_name} still reads ${now.value} but the report is now ${agoText(now.age_seconds)} old, past its freshness limit. Nothing newer has arrived.`);
    } else if (now.conflict?.kind === 'disagreement' && was?.conflict?.kind !== 'disagreement') {
      add('conflict', `${now.name}: sources now disagree about ${now.variable_name}.`);
    } else if (present(now) && present(was) && now.claim_id !== was.claim_id && now.observed_end > was.observed_end) {
      add('reconfirmed', `${now.name}: ${now.variable_name} ${now.value} was reported again (${when(now)}).`);
    } else unchanged++;
  }
  changes.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const counts = Object.fromEntries(KIND_ORDER.map(k => [k, changes.filter(c => c.kind === k).length]));
  return { changes, counts, unchanged };
}

// A client may remember only the time it last looked. The server rebuilds what was known then (never newer),
// so the answer does not depend on anything stored on the device.
export function sinceBounds({ sinceMs, nowMs, maxLookbackHours }) {
  if (!Number.isFinite(sinceMs)) return { error: 'Give the time you last looked.' };
  if (sinceMs > nowMs) return { error: 'That time is in the future.' };
  const floor = nowMs - maxLookbackHours * 3600e3;
  return { since: Math.max(sinceMs, floor), clamped: sinceMs < floor };
}

export function changeHeadline(result, { tz, sinceMs, nowMs }) {
  const at = fmtWhen(sinceMs, tz, nowMs), n = result.changes.length;
  if (!n) return `Since ${at}: nothing has changed in what we know.`;
  const parts = [];
  const c = result.counts;
  if (c.changed) parts.push(`${c.changed} changed`);
  if (c.conflict) parts.push(`${c.conflict} now disputed`);
  if (c.expired) parts.push(`${c.expired} expired`);
  if (c.went_stale) parts.push(`${c.went_stale} gone stale`);
  if (c.new) parts.push(`${c.new} new`);
  if (c.reconfirmed) parts.push(`${c.reconfirmed} re-confirmed`);
  return `Since ${at}: ${parts.join(', ')}. ${result.unchanged} other items are unchanged.`;
}
