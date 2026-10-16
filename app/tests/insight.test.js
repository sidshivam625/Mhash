import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatmap, buildTimeline, buildDecay, wilson, interpolate, crossing, fitHalfLife, eligibleAt, reviewStateAt, ruleFor } from '../features/insight.js';

const T0 = Date.parse('2026-10-14T00:00:00Z'), H = 3600e3, M = 60e3;
const at = ms => new Date(T0 + ms).toISOString();
let id = 0;
const claim = (o = {}) => {
  const observed = T0 + (o.obsMin ?? 0) * M, known = observed + (o.delayMin ?? 5) * M;
  return { claim_id: ++id, entity_key: o.entity ?? 'road', name: 'Road', entity_type: 'road', variable_key: o.variable ?? 'accessibility', scope_key: '',
    item: `${o.entity ?? 'road'}|${o.variable ?? 'accessibility'}|`, value: o.value ?? 'open', observed_end: at(observed - T0), observed, known, known_at: at(known - T0),
    dataset_key: o.source ?? 'official', source: o.source ?? 'official', requires_review: o.review ?? false, declared_origin_key: o.origin ?? null, verified_origin_id: null };
};
const rules = [{ variable_key: 'accessibility', entity_type: 'road', max_age_seconds: 1800, threshold_basis: 'product_rule' }];
const variables = new Map([['accessibility', { display_name: 'Accessibility', value_kind: 'categorical' }], ['gauge_height', { display_name: 'Gauge', value_kind: 'continuous' }]]);
const none = new Map();

test('a report is usable only after it was known, and unreviewed ones only after acceptance', () => {
  const open = claim({ obsMin: 10, delayMin: 20 }), needs = claim({ obsMin: 10, delayMin: 5, review: true });
  assert.equal(eligibleAt(open, none, T0 + 25 * M), false);     // observed but not yet received
  assert.equal(eligibleAt(open, none, T0 + 31 * M), true);
  const reviews = new Map([[needs.claim_id, [{ at: T0 + 60 * M, accept: true }, { at: T0 + 120 * M, accept: false }]]]);
  assert.equal(reviewStateAt(needs, reviews, T0 + 30 * M), 'pending');
  assert.equal(eligibleAt(needs, reviews, T0 + 30 * M), false);
  assert.equal(eligibleAt(needs, reviews, T0 + 90 * M), true);
  assert.equal(eligibleAt(needs, reviews, T0 + 130 * M), false); // a later rejection removes it again
});

test('rules prefer the entity-type rule, then the generic one, then none', () => {
  const all = [{ variable_key: 'v', entity_type: null, max_age_seconds: 9 }, { variable_key: 'v', entity_type: 'road', max_age_seconds: 5 }];
  assert.equal(ruleFor(all, 'v', 'road').max_age_seconds, 5);
  assert.equal(ruleFor(all, 'v', 'shelter').max_age_seconds, 9);
  assert.equal(ruleFor(all, 'w', 'road'), null);
});

test('heat map: age grows between reports, resets on a new one, and is empty before the first report arrives', () => {
  const claims = [claim({ obsMin: 0, delayMin: 0 }), claim({ obsMin: 90, delayMin: 0 })];
  const map = buildHeatmap({ claims, reviews: none, rules }, { cutoffMs: T0 + 120 * M, buckets: 4 });     // columns at 30, 60, 90, 120 min
  const [row] = map.rows;
  assert.deepEqual(row.cells, [1800, 3600, 0, 1800]);
  assert.equal(row.limit_seconds, 1800);
  assert.equal(row.stale_share, 0.25);                 // only the 60-minute column is past the 30-minute limit
  assert.deepEqual(map.columns.map(c => [c.fresh, c.stale]), [[1, 0], [0, 1], [1, 0], [1, 0]]);
});

test('heat map never shows a report that arrives after the column it would colour', () => {
  const early = claim({ entity: 'early', obsMin: 0, delayMin: 0 }), late = claim({ entity: 'late', obsMin: 10, delayMin: 100 });   // late is seen at minute 110
  const map = buildHeatmap({ claims: [early, late], reviews: none, rules }, { cutoffMs: T0 + 120 * M, buckets: 4 });       // columns at 30, 60, 90, 120
  const row = map.rows.find(r => r.entity_key === 'late');
  assert.deepEqual(row.cells, [null, null, null, 110 * 60]);
});

test('heat map counts "nothing yet" as unreassuring and sorts the worst properties first', () => {
  const quiet = claim({ entity: 'quiet', obsMin: 0, delayMin: 0 }), busy = [0, 20, 40, 60, 80, 100].map(m => claim({ entity: 'busy', obsMin: m, delayMin: 0 }));
  const map = buildHeatmap({ claims: [quiet, ...busy], reviews: none, rules }, { cutoffMs: T0 + 120 * M, buckets: 4 });
  assert.deepEqual(map.rows.map(r => r.entity_key), ['quiet', 'busy']);
});

test('timeline lists each source separately with observed time, arrival and delay, and the review state at the cutoff', () => {
  const a = claim({ source: 'official', obsMin: 0, delayMin: 3 }), b = claim({ source: 'news_posts', obsMin: 10, delayMin: 90, value: 'blocked', review: true });
  const t = buildTimeline({ claims: [a, b, claim({ entity: 'other' })], reviews: none, rules }, { cutoffMs: T0 + 3 * H, entityKey: 'road', variableKey: 'accessibility' });
  assert.deepEqual(t.sources.map(s => [s.key, s.reports, s.median_delay_seconds]), [['official', 1, 180], ['news_posts', 1, 5400]]);
  assert.deepEqual(t.reports.map(r => [r.value, r.review_state, r.structured]), [['open', 'not_required', true], ['blocked', 'pending', false]]);
  assert.equal(buildTimeline({ claims: [a], reviews: none, rules }, { cutoffMs: T0, entityKey: 'nobody', variableKey: 'accessibility' }), null);
});

test('wilson interval brackets the rate and tightens with more data', () => {
  const small = wilson(9, 10), large = wilson(90, 100);
  assert.ok(small.lo < 0.9 && small.hi > 0.9 && large.lo < 0.9 && large.hi > 0.9);
  assert.ok(large.hi - large.lo < small.hi - small.lo);
  assert.deepEqual(wilson(0, 0), { lo: 0, hi: 1 });
});

// A road whose state flips every 100 minutes, reported every 10 minutes by two independent sources.
function flipping(count = 40) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const m = i * 10, value = Math.floor(m / 100) % 2 ? 'closed' : 'open';
    out.push(claim({ obsMin: m, delayMin: 1, value, source: 'official', origin: `o${i}` }));
    out.push(claim({ obsMin: m + 3, delayMin: 1, value, source: 'sensor', origin: `s${i}` }));
  }
  return out;
}

test('decay: agreement falls as the gap grows, and the limit is judged against the target', () => {
  const r = buildDecay({ claims: flipping(), reviews: none, rules, variables }, { cutoffMs: T0 + 24 * H, minBinPairs: 10, targetAgreement: 0.9 });
  const [curve] = r.curves;
  assert.equal(curve.variable_key, 'accessibility'); assert.ok(curve.pairs > 200);
  const rates = curve.bins.filter(b => b.n >= 10).map(b => b.rate);
  assert.ok(rates[0] > 0.9, `short gaps should agree: ${rates[0]}`);
  assert.ok(rates.at(-1) < rates[0], 'long gaps should agree less');
  assert.ok(curve.persistence_age_seconds > 0 && curve.half_life_seconds > 0);
  assert.equal(curve.limit_seconds, 1800);
  assert.ok(['stricter_than_needed', 'close_to_target', 'looser_than_needed', 'noisy_reports', 'limit_shorter_than_measurable'].includes(curve.verdict), curve.verdict);
  assert.ok(curve.measured_from_s > 0 && curve.measured_to_s > curve.measured_from_s);
});

test('decay excludes copies: a report repeated from the same origin is not independent confirmation', () => {
  const origin = 'bulletin-7', claims = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110].map((m, i) => claim({ obsMin: m, value: i < 6 ? 'open' : 'closed', origin }));
  const r = buildDecay({ claims, reviews: none, rules, variables }, { cutoffMs: T0 + 24 * H });
  assert.equal(r.curves.length, 0);       // every pair shares one origin, so nothing is left to measure
});

test('decay leaves out numeric variables and says why', () => {
  const claims = [0, 10, 20].map(m => ({ ...claim({ obsMin: m, variable: 'gauge_height', value: 3 + m }) }));
  const r = buildDecay({ claims, reviews: none, rules, variables }, { cutoffMs: T0 + 24 * H });
  assert.deepEqual(r.skipped.map(s => s.variable_key), ['gauge_height']);
});

test('curve helpers: interpolation, crossing and the half-life fit recover a known curve', () => {
  const h = 3600, bins = [300, 900, 1800, 3600, 7200, 14400, 28800].map(g => ({ mid_s: g, n: 100, rate: 2 ** (-g / h) }));
  assert.ok(Math.abs(interpolate(bins, 3600) - 0.5) < 1e-9);
  assert.equal(interpolate(bins, 10), null);
  const c = crossing(bins, 0.9);
  assert.ok(c > 300 && c < 900, `crossing ${c}`);
  assert.equal(crossing([{ mid_s: 600, n: 50, rate: 0.5 }, { mid_s: 1200, n: 50, rate: 0.4 }], 0.9), null);   // already below at the shortest gap: not observed
  assert.ok(Math.abs(fitHalfLife(bins) - h) / h < 0.1, `fit ${fitHalfLife(bins)}`);
  assert.equal(fitHalfLife(bins.slice(0, 2)), null);
});

test('verdicts: above target is conclusive; below target is only conclusive when the reports are not noisy', () => {
  const mk = (limitMin, flipEveryMin, noise) => {
    const claims = [];
    for (let i = 0; i < 60; i++) { const m = i * 10, v = Math.floor(m / flipEveryMin) % 2 ? 'closed' : 'open'; claims.push(claim({ obsMin: m, delayMin: 1, value: v, source: 'a', origin: 'a' + i })); claims.push(claim({ obsMin: m + 2, delayMin: 1, value: noise && i % 2 ? (v === 'open' ? 'closed' : 'open') : v, source: 'b', origin: 'b' + i })); }
    return buildDecay({ claims, reviews: none, rules: [{ variable_key: 'accessibility', entity_type: null, max_age_seconds: limitMin * 60, threshold_basis: 'product_rule' }], variables }, { cutoffMs: T0 + 24 * H, minBinPairs: 10, targetAgreement: 0.9 }).curves[0].verdict;
  };
  assert.equal(mk(40, 2000, false), 'stricter_than_needed');     // almost never changes: a 40 minute limit is too strict
  assert.equal(mk(160, 100, false), 'looser_than_needed');       // flips every 100 minutes and the reports are clean
  assert.equal(mk(160, 100, true), 'noisy_reports');             // same dynamics but half the second source is wrong: cannot tell
});
