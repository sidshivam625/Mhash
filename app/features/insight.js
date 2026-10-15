// Three analyst views that answer questions the evidence alone can answer, with no model:
//
//   heatmap   WHERE and WHEN was our picture thin?      age of the newest usable report per property, over time
//   timeline  WHY do the sources disagree?              every source's reports for one property, observed vs arrived
//   decay     HOW FAST does this kind of information go stale, and is our limit right?
//             how often an independent later report still agrees with an earlier one, by gap
//
// Everything is computed from what was KNOWN at the cutoff (knowledge time, review decisions made by then), so a replay
// never sees the future. The pure functions below take plain data and are tested without a database.
import { modeOf } from '../service.js';

const MIN = 60e3, HOUR = 3600e3;

// ---- loading -------------------------------------------------------------------------------------------------------
export async function loadInsightData(c, { incident, cutoff, maxRows }) {
  const mode = modeOf(incident);
  const rows = (await c.query(`
    SELECT c.claim_id, e.entity_key, e.name, e.entity_type, c.variable_key, c.scope_key, c.value_num, c.value_text,
           c.observed_end, c.declared_origin_key, c.verified_origin_id,
           d.dataset_key, d.title AS source, d.requires_review, d.update_mode,
           (SELECT min(k.knowledge_at) FROM core.record_knowledge k
              JOIN ref.mode_bases mb ON mb.knowledge_basis = k.knowledge_basis AND mb.mode_key = $1
             WHERE k.record_id = r.record_id) AS known_at
    FROM core.current_versions_known_at($1, $3) r
    JOIN core.record_incidents ri ON ri.record_id = r.record_id AND ri.incident_id = $2
    JOIN analysis.claims c ON c.record_id = r.record_id
    JOIN core.entities e ON e.entity_id = c.entity_id
    JOIN core.entity_incidents ei ON ei.entity_id = e.entity_id AND ei.incident_id = $2
    JOIN core.datasets d ON d.dataset_id = r.dataset_id
    WHERE c.claim_kind = 'observation' AND c.observed_end IS NOT NULL AND c.observed_end <= $3
    ORDER BY c.claim_id LIMIT $4`, [mode, incident.incident_id, cutoff, maxRows + 1])).rows;
  const truncated = rows.length > maxRows;
  const claims = rows.slice(0, maxRows).map(r => ({
    ...r, value: r.value_text ?? r.value_num, observed: Date.parse(r.observed_end), known: Date.parse(r.known_at),
    item: itemKey(r.entity_key, r.variable_key, r.scope_key)
  })).filter(r => Number.isFinite(r.known));

  const reviews = new Map();
  const events = (await c.query(`SELECT claim_id, decision, created_at FROM analysis.review_events
    WHERE claim_id = ANY($1::bigint[]) AND decision IN ('accept','reject') AND created_at <= $2 ORDER BY created_at, review_id`,
  [claims.map(x => x.claim_id), cutoff])).rows;
  for (const ev of events) append(reviews, Number(ev.claim_id), { at: Date.parse(ev.created_at), accept: ev.decision === 'accept' });

  const rules = (await c.query('SELECT variable_key, entity_type, max_age_seconds, threshold_basis FROM analysis.freshness_rules ORDER BY rule_id DESC')).rows;
  const variables = new Map((await c.query('SELECT variable_key, display_name, value_kind FROM ref.variables')).rows.map(v => [v.variable_key, v]));
  return { claims, reviews, rules, variables, truncated };
}

export const itemKey = (entity, variable, scope = '') => `${entity}|${variable}|${scope}`;

export function ruleFor(rules, variableKey, entityType) {
  return rules.find(r => r.variable_key === variableKey && r.entity_type === entityType) ?? rules.find(r => r.variable_key === variableKey && r.entity_type === null) ?? null;
}

// ---- eligibility: would this report have been used at time t? ------------------------------------------------------------
// Known by then, and either accepted by a decision made by then, or from a source that needs no review and not rejected.
export function reviewStateAt(claim, reviews, t) {
  const last = (reviews.get(Number(claim.claim_id)) ?? []).filter(r => r.at <= t).at(-1);
  if (last) return last.accept ? 'accepted' : 'rejected';
  return claim.requires_review ? 'pending' : 'not_required';
}
export function eligibleAt(claim, reviews, t) {
  return claim.known <= t && claim.observed <= t && ['accepted', 'not_required'].includes(reviewStateAt(claim, reviews, t));
}

function append(map, key, value) { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); }
const groupBy = (list, key) => { const m = new Map(); for (const x of list) append(m, key(x), x); return m; };

// ---- 1. staleness heat map ----------------------------------------------------------------------------------------------
export function buildHeatmap({ claims, reviews, rules }, { cutoffMs, buckets }) {
  if (!claims.length) return { columns: [], rows: [], start: null, end: new Date(cutoffMs).toISOString() };
  const start = Math.min(...claims.map(c => c.known)), span = Math.max(cutoffMs - start, MIN), step = span / buckets;
  const times = Array.from({ length: buckets }, (_, i) => start + step * (i + 1));
  const rows = [];
  for (const list of groupBy(claims, c => c.item).values()) {
    const head = list[0], rule = ruleFor(rules, head.variable_key, head.entity_type), limit = rule?.max_age_seconds ?? null;
    const cells = times.map(t => {
      let newest = -Infinity;
      for (const c of list) if (c.observed > newest && eligibleAt(c, reviews, t)) newest = c.observed;
      return Number.isFinite(newest) ? Math.round((t - newest) / 1000) : null;
    });
    const observed = cells.filter(x => x !== null);
    const stale = limit ? observed.filter(a => a > limit).length : 0;
    rows.push({ id: head.item, entity_key: head.entity_key, name: head.name, entity_type: head.entity_type, variable_key: head.variable_key,
      scope_key: head.scope_key, limit_seconds: limit, threshold_basis: rule?.threshold_basis ?? null, cells,
      stale_share: cells.length ? Math.round(((stale + (cells.length - observed.length)) / cells.length) * 100) / 100 : 0 });
  }
  rows.sort((a, b) => b.stale_share - a.stale_share || a.name.localeCompare(b.name));
  // One strip across the top: what share of properties had a usable, in-limit report at each moment.
  const columns = times.map((t, j) => {
    let fresh = 0, stale = 0, none = 0;
    for (const r of rows) { const a = r.cells[j]; if (a === null) none++; else if (r.limit_seconds && a > r.limit_seconds) stale++; else fresh++; }
    return { t: new Date(t).toISOString(), fresh, stale, none };
  });
  return { start: new Date(start).toISOString(), end: new Date(cutoffMs).toISOString(), columns, rows };
}

// ---- 2. multi-source timeline ---------------------------------------------------------------------------------------------
export function buildTimeline({ claims, reviews, rules }, { cutoffMs, entityKey, variableKey, scopeKey = '' }) {
  const list = claims.filter(c => c.item === itemKey(entityKey, variableKey, scopeKey));
  if (!list.length) return null;
  const head = list[0], rule = ruleFor(rules, variableKey, head.entity_type);
  const reports = list.map(c => ({
    claim_id: c.claim_id, source_key: c.dataset_key, source: c.source, structured: !/narrative|news|text|social|passage/i.test(`${c.dataset_key} ${c.source}`),
    observed_at: c.observed_end, known_at: new Date(c.known).toISOString(), delay_seconds: Math.max(0, Math.round((c.known - c.observed) / 1000)),
    value: c.value, review_state: reviewStateAt(c, reviews, cutoffMs), declared_origin: c.declared_origin_key
  })).sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  const sources = [...groupBy(reports, r => r.source_key)].map(([key, rs]) => ({ key, title: rs[0].source, reports: rs.length, median_delay_seconds: median(rs.map(r => r.delay_seconds)) }));
  return { entity_key: entityKey, name: head.name, variable_key: variableKey, scope_key: scopeKey, limit_seconds: rule?.max_age_seconds ?? null,
    threshold_basis: rule?.threshold_basis ?? null, cutoff: new Date(cutoffMs).toISOString(), sources, reports };
}

// ---- 3. information decay -------------------------------------------------------------------------------------------------
export const DEFAULT_EDGES_MIN = [0, 5, 10, 20, 40, 80, 160, 320, 640, 1440];

export function wilson(agree, n, z = 1.96) {
  if (!n) return { lo: 0, hi: 1 };
  const p = agree / n, d = 1 + (z * z) / n, centre = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
// Two reports are NOT independent when they trace to the same upstream origin (a copy); agreement between them says nothing.
const sameOrigin = (a, b) => (a.declared_origin_key && a.declared_origin_key === b.declared_origin_key) || (a.verified_origin_id && a.verified_origin_id === b.verified_origin_id);

export function buildDecay({ claims, reviews, rules, variables }, { cutoffMs, edgesMin = DEFAULT_EDGES_MIN, minBinPairs = 10, maxGapHours = 24, targetAgreement = 0.9 }) {
  const edges = edgesMin.map(m => m * MIN), usable = claims.filter(c => eligibleAt(c, reviews, cutoffMs));
  const out = [], skipped = new Map();
  for (const [variableKey, ofVariable] of groupBy(usable, c => c.variable_key)) {
    const meta = variables.get(variableKey);
    if (meta && meta.value_kind !== 'categorical') { skipped.set(variableKey, 'numeric: needs a tolerance policy before "agreement" means anything'); continue; }
    const bins = edges.slice(0, -1).map((from, i) => ({ from_s: from / 1000, to_s: edges[i + 1] / 1000, n: 0, agree: 0, gapSum: 0 }));
    let pairs = 0, droppedCopies = 0;
    for (const list of groupBy(ofVariable, c => c.item).values()) {
      list.sort((a, b) => a.observed - b.observed);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const gap = list[j].observed - list[i].observed;
        if (gap <= 0 || gap > maxGapHours * HOUR) continue;
        if (sameOrigin(list[i], list[j])) { droppedCopies++; continue; }
        const bin = bins.find(b => gap >= b.from_s * 1000 && gap < b.to_s * 1000);
        if (!bin) continue;
        bin.n++; bin.gapSum += gap / 1000; if (String(list[i].value) === String(list[j].value)) bin.agree++; pairs++;
      }
    }
    if (!pairs) continue;
    const head = ofVariable[0], rule = ruleFor(rules, variableKey, head.entity_type);
    const outBins = bins.map(b => ({ from_s: b.from_s, to_s: b.to_s, n: b.n, agree: b.agree, mid_s: b.n ? Math.round(b.gapSum / b.n) : Math.round((b.from_s + b.to_s) / 2),
      rate: b.n ? b.agree / b.n : null, ...wilson(b.agree, b.n) }));
    const reliable = outBins.filter(b => b.n >= minBinPairs);
    const limit = rule?.max_age_seconds ?? null, atLimit = limit !== null ? interpolate(reliable, limit) : null;
    const measuredFrom = reliable[0]?.mid_s ?? null, measuredTo = reliable.at(-1)?.mid_s ?? null;
    out.push({
      variable_key: variableKey, name: meta?.display_name ?? variableKey, entity_type: head.entity_type, limit_seconds: limit, threshold_basis: rule?.threshold_basis ?? null,
      pairs, copies_excluded: droppedCopies, bins: outBins, half_life_seconds: fitHalfLife(reliable),
      persistence_age_seconds: crossing(reliable, targetAgreement), agreement_at_limit: atLimit,
      // Reports are rarely close together in time, so short gaps may be unmeasurable. Say what range the data does cover.
      measured_from_s: measuredFrom, measured_to_s: measuredTo, rate_at_shortest: reliable[0]?.rate ?? null,
      verdict: verdict({ atLimit, limit, target: targetAgreement, measuredFrom, measuredTo, bins: reliable.length, rateAtShortest: reliable[0]?.rate ?? null })
    });
  }
  out.sort((a, b) => b.pairs - a.pairs);
  return { target_agreement: targetAgreement, min_bin_pairs: minBinPairs, curves: out, skipped: [...skipped].map(([variable_key, reason]) => ({ variable_key, reason })) };
}

// Linear interpolation of the agreement rate at a given age, between reliable bins. Null when outside what the data covers.
export function interpolate(bins, ageSeconds) {
  const pts = bins.filter(b => b.rate !== null).map(b => [b.mid_s, b.rate]);
  if (pts.length < 2 || ageSeconds < pts[0][0] || ageSeconds > pts.at(-1)[0]) return null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (ageSeconds >= x0 && ageSeconds <= x1) return x1 === x0 ? y0 : y0 + ((y1 - y0) * (ageSeconds - x0)) / (x1 - x0);
  }
  return null;
}
// The age at which agreement first falls to `level`, read off the data (no model). Null when it never does within the
// measured gaps, or when it was already below at the shortest gap we can measure.
export function crossing(bins, level) {
  const pts = bins.filter(b => b.rate !== null).map(b => [b.mid_s, b.rate]);
  if (!pts.length) return null;
  if (pts[0][1] < level) return null;       // already below the level at the shortest measurable gap, so the crossing is not observed
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (y0 >= level && y1 < level) return Math.round(x0 + ((y0 - level) * (x1 - x0)) / (y0 - y1));
  }
  return null;     // never dropped to the level within the observed gaps
}
// The simplest age-only baseline, P(g) = 2^(-g/h), fitted by weighted least squares. It is an overlay for comparison,
// not a forecast; the reliability models planned for the ML pipeline are the real successors of this curve.
export function fitHalfLife(bins) {
  const pts = bins.filter(b => b.rate !== null);
  if (pts.length < 3) return null;
  let best = null;
  for (let h = 60; h <= 100 * 86400; h *= 1.08) {
    const sse = pts.reduce((s, b) => s + b.n * (b.rate - 2 ** (-b.mid_s / h)) ** 2, 0);
    if (!best || sse < best.sse) best = { h, sse };
  }
  return Math.round(best.h);
}
// What the curve can and cannot tell us about a limit. Agreement between reports is (nearly) never HIGHER than the true
// persistence of a state, because report errors only ever lower it (validated against simulator truth in
// sim/insight-validation.test.js). So agreement above the target at the limit is conclusive: the limit is stricter than
// needed. Agreement below the target is not, when reports already disagree at short gaps, because noise and real change
// look the same; only low-noise curves can say a limit is too loose.
function verdict({ atLimit, limit, target, measuredFrom, measuredTo, bins, rateAtShortest }) {
  if (bins < 2) return 'not_enough_data';
  if (limit === null) return 'no_limit';
  if (limit < measuredFrom) return 'limit_shorter_than_measurable';
  if (limit > measuredTo) return 'limit_longer_than_measured';
  if (atLimit === null) return 'not_enough_data';
  if (atLimit > target + 0.05) return 'stricter_than_needed';
  if (rateAtShortest !== null && rateAtShortest < target) return 'noisy_reports';
  return atLimit < target - 0.05 ? 'looser_than_needed' : 'close_to_target';
}

// ---- service ------------------------------------------------------------------------------------------------------------------
export class Insight {
  constructor({ workspace, db, cfg }) { Object.assign(this, { ws: workspace, db, cfg }); }

  async data(key, asOf, user) {
    this.ws.permitted(user, key, ['analyst']);     // heavy and analytical, so staff only; replay (asOf) needs the same
    return this.db.transaction('read', async c => {
      const incident = await this.ws.incident(c, key, user), cutoff = await this.ws.cutoff(c, asOf);
      const data = await loadInsightData(c, { incident, cutoff, maxRows: this.cfg.insight.maxRows });
      const settings = await this.ws.settings(c, incident);
      return { data, cutoff, cutoffMs: Date.parse(cutoff), time_zone: settings.time_zone };
    });
  }
  async heatmap(key, { asOf, buckets } = {}, user) {
    const n = Math.min(this.cfg.insight.maxBuckets, Math.max(6, Number(buckets) || this.cfg.insight.buckets));
    const { data, cutoff, cutoffMs, time_zone } = await this.data(key, asOf, user);
    return { cutoff, time_zone, truncated: data.truncated, ...buildHeatmap(data, { cutoffMs, buckets: n }) };
  }
  async timeline(key, { asOf, entity_key, variable_key, scope_key } = {}, user) {
    if (!entity_key || !variable_key) { const e = new Error('Choose a place and a property.'); e.status = 400; throw e; }
    const { data, cutoff, cutoffMs, time_zone } = await this.data(key, asOf, user);
    const result = buildTimeline(data, { cutoffMs, entityKey: entity_key, variableKey: variable_key, scopeKey: scope_key ?? '' });
    if (!result) { const e = new Error('No reports for that place and property at this time.'); e.status = 404; throw e; }
    return { cutoff, time_zone, ...result };
  }
  async decay(key, { asOf } = {}, user) {
    const { data, cutoff, cutoffMs, time_zone } = await this.data(key, asOf, user);
    const { targetAgreement, minBinPairs, maxGapHours } = this.cfg.insight;
    return { cutoff, time_zone, truncated: data.truncated, ...buildDecay(data, { cutoffMs, minBinPairs, maxGapHours, targetAgreement }) };
  }
}
