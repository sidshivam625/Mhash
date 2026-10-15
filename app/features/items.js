// Turns a workspace snapshot (cards + evidence) into plain "public items": one per place-and-property, with a
// display value, the time of the newest accepted evidence, and the exact moment it will cross its freshness
// limit. Every public feature reads these, so they cannot disagree about what is fresh or when it goes stale.
import { fmtWhen, agoText } from './time.js';

export async function loadVocabulary(c) {
  const rows = (await c.query(`SELECT v.variable_key, v.display_name, v.value_kind, v.allowed_values, u.symbol AS unit_symbol
    FROM ref.variables v LEFT JOIN ref.units u ON u.unit_key = v.canonical_unit`)).rows;
  return new Map(rows.map(r => [r.variable_key, r]));
}

const words = s => String(s).replaceAll('_', ' ');
export function displayValue(variable, num, text) {
  if (text !== null && text !== undefined) return words(text);
  if (num === null || num === undefined) return null;
  const n = Math.abs(num) >= 100 ? Math.round(num) : Math.round(num * 100) / 100;
  const unit = variable?.unit_symbol;
  if (!unit || unit === '#') return String(n);   // '#' is the symbol for a plain count
  return unit === '%' ? `${n}%` : `${n} ${unit}`;
}

const itemId = (entityKey, variableKey, scopeKey = '') => `${entityKey}|${variableKey}|${scopeKey}`;

const STATE = { recent: 'fresh', stale: 'stale', missing: 'no_report', unconfirmed: 'unconfirmed', unknown_time: 'unknown_time', no_rule: 'no_rule' };

export function toItems(snapshot, vocabulary, { tz = 'UTC' } = {}) {
  const cutoffMs = Date.parse(snapshot.cutoff);
  const claimById = new Map(snapshot.evidence.map(e => [e.claim_id, e]));
  return snapshot.cards.map(card => {
    const v = vocabulary.get(card.variable_key);
    const cur = card.current, state = STATE[card.freshness] ?? 'no_rule';
    const observedMs = cur?.observed_end ? Date.parse(cur.observed_end) : null;
    const limit = card.rule?.max_age_seconds ?? null;
    const staleAtMs = state === 'fresh' && observedMs !== null && limit ? observedMs + limit * 1000 : null;
    let conflict = null;
    if (card.comparison) {
      conflict = {
        kind: card.comparison.kind, pending: card.comparison.pending,
        values: card.comparison.claim_ids.map(id => claimById.get(id)).filter(Boolean).map(e => ({
          claim_id: e.claim_id, value: displayValue(v, e.value_num, e.value_text), observed_end: e.observed_end, source: e.source, review_state: e.review_state
        }))
      };
    }
    const latest = card.latest_report;
    return {
      id: itemId(card.entity_key, card.variable_key, card.scope_key),
      entity_key: card.entity_key, name: card.name, entity_type: card.entity_type,
      variable_key: card.variable_key, variable_name: v?.display_name ?? card.variable_key, scope_key: card.scope_key,
      state,
      value: cur ? displayValue(v, cur.value_num, cur.value_text) : null,
      raw_value: cur ? (cur.value_text ?? cur.value_num) : null,
      claim_id: cur?.claim_id ?? null,
      observed_end: cur?.observed_end ?? null,
      age_seconds: card.age_seconds,
      limit_seconds: limit,
      threshold_basis: card.rule ? card.rule.threshold_basis : null,
      stale_at: staleAtMs === null ? null : new Date(staleAtMs).toISOString(),
      source: cur?.source ?? null, publisher: cur?.publisher ?? null,
      verified_origins: card.verified_origins ?? 0,
      expired: !!card.expired,
      // A newer report exists that nobody has reviewed yet. It is shown as such, never as the current value.
      newer_unreviewed: latest && cur && latest.claim_id !== cur.claim_id && latest.observed_end > cur.observed_end ? { value: displayValue(v, latest.value_num, latest.value_text), observed_end: latest.observed_end, review_state: latest.review_state } : null,
      conflict,
      geometry: card.geometry ?? null
    };
  });
}

// One short factual line. Fixed wording; the model never writes this.
export function itemLine(item, tz, refMs) {
  const when = item.observed_end ? fmtWhen(Date.parse(item.observed_end), tz, refMs) : null;
  switch (item.state) {
    case 'fresh': return `${item.name}: ${item.variable_name} ${item.value}, reported ${when} (${agoText(item.age_seconds)} ago)`;
    case 'stale': return `${item.name}: last report ${when} said ${item.variable_name} ${item.value}. That is ${agoText(item.age_seconds)} old and past its freshness limit`;
    case 'unconfirmed': return `${item.name}: ${item.variable_name} reports exist but none has been confirmed yet`;
    case 'unknown_time': return `${item.name}: a report exists but does not say when it was observed`;
    case 'no_report': return `${item.name}: nothing has been reported for ${item.variable_name}`;
    default: return `${item.name}: ${item.variable_name} ${item.value ?? 'unknown'} (no freshness rule defined)`;
  }
}
