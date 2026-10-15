// Can the decay curve measured from REPORTS ALONE be trusted on a real incident, where the truth is unknown?
// The simulator knows the hidden truth, so we can check. For each categorical variable we compare
//   report curve : how often an independent later report agrees with an earlier one, by gap (all the app can compute), with
//   truth curve  : how often the real state at t still holds at t + gap (only the simulator knows).
//
// What the data shows, and what this test therefore asserts (we first tried "the curves are equal" and "normalising removes
// the noise"; neither holds, so they are not claimed):
//   1. Report agreement is a CONSERVATIVE lower bound on true persistence. Report errors can only lower agreement.
//   2. It is far below the truth at short gaps for noisy variables (reports disagree because some are wrong, not because
//      the world changed), and converges to it for reliable ones. So it must be read as "persistence x report accuracy".
//   3. Variables that really change faster also look faster in the reports (the ordering is preserved).
//   4. Therefore "agreement is above the target at the limit" is conclusive (the limit is stricter than needed), and the
//      app refuses to call a limit too loose when reports are noisy even at short gaps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRun } from './generate.js';
import { VOCAB } from './kit.js';
import { buildDecay, interpolate } from '../app/features/insight.js';

const END = Date.parse('2026-10-15T12:00:00Z'), MIN = 60e3;

// Reports in the shape the analyst views read from the database.
function asClaims(run) {
  let id = 0;
  return run.reports.flatMap(rep => rep.claims.filter(c => VOCAB[c.variable]).map(c => ({
    claim_id: ++id, entity_key: c.entity, name: c.entity, entity_type: run.w.byKey.get(c.entity)?.type ?? 'x', variable_key: c.variable, scope_key: '',
    item: `${c.entity}|${c.variable}|`, value: c.value, observed: c.obsEnd, known: rep.emit, observed_end: new Date(c.obsEnd).toISOString(), known_at: new Date(rep.emit).toISOString(),
    dataset_key: rep.source, source: rep.source, requires_review: false, declared_origin_key: rep.declared ?? null, verified_origin_id: rep.originVerified ? rep.originKey : null
  })));
}

// P(true state at t == true state at t + gap), sampled across the run, for one variable.
function truthAgreement(run, variable, gapMs) {
  let agree = 0, n = 0;
  for (const e of run.w.entities) {
    if (!run.w.segments.has(`${e.key}|${variable}`)) continue;
    for (let t = run.w.t0; t + gapMs <= run.w.tEnd; t += 5 * MIN) { n++; if (String(run.w.valueAt(e.key, variable, t)) === String(run.w.valueAt(e.key, variable, t + gapMs))) agree++; }
  }
  return n ? agree / n : null;
}

const runs = new Map();
const worldOf = async hazard => runs.get(hazard) ?? runs.set(hazard, await buildRun({ hazard, presetName: 'rich', seed: 42, endMs: END })).get(hazard);

async function comparisons() {
  const out = [];
  for (const hazard of ['flood', 'tsunami', 'wildfire']) {
    const run = await worldOf(hazard);
    const decay = buildDecay({ claims: asClaims(run), reviews: new Map(), rules: [], variables: new Map() }, { cutoffMs: END, minBinPairs: 30, maxGapHours: 24 });
    for (const curve of decay.curves) for (const bin of curve.bins.filter(b => b.n >= 30)) {
      const truth = truthAgreement(run, curve.variable_key, bin.mid_s * 1000);
      if (truth !== null) out.push({ hazard, variable: curve.variable_key, gap_min: Math.round(bin.mid_s / 60), report: bin.rate, truth, n: bin.n });
    }
  }
  return out;
}

test('report agreement is a conservative lower bound on true persistence, and preserves which variables change faster', async () => {
  const rows = await comparisons();
  assert.ok(rows.length >= 30, `enough measurable bins to compare (got ${rows.length})`);

  const overshoot = Math.max(...rows.map(c => c.report - c.truth));
  assert.ok(overshoot < 0.1, `reports must not look much MORE stable than reality (max overshoot ${overshoot.toFixed(3)})`);

  const longGaps = rows.filter(c => c.gap_min >= 900), mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(mean(longGaps.map(c => Math.abs(c.report - c.truth))) < 0.12, 'over long gaps real change dominates report noise, so the curves converge');

  const byVariable = new Map();
  for (const c of rows) { const k = `${c.hazard}/${c.variable}`; byVariable.set(k, [...(byVariable.get(k) ?? []), c]); }
  const means = [...byVariable.values()].filter(v => v.length >= 3).map(v => [mean(v.map(c => c.report)), mean(v.map(c => c.truth))]);
  let concordant = 0, pairs = 0;
  for (let i = 0; i < means.length; i++) for (let j = i + 1; j < means.length; j++) {
    const dt = means[i][1] - means[j][1];
    if (Math.abs(dt) > 0.05) { pairs++; if (Math.sign(means[i][0] - means[j][0]) === Math.sign(dt)) concordant++; }
  }
  assert.ok(pairs >= 6 && concordant / pairs >= 0.75, `ordering of variables by speed of change: ${concordant}/${pairs} agree`);
  console.log(`# decay validation: ${rows.length} bins, max overshoot ${overshoot.toFixed(3)}, ordering ${concordant}/${pairs}`);
});

test('a limit judged "stricter than needed" really is: the true state still held at least as often as claimed', async () => {
  let judged = 0;
  for (const hazard of ['flood', 'tsunami', 'wildfire']) {
    const run = await worldOf(hazard);
    for (const limitMin of [60, 120, 240]) {
      const decay = buildDecay({ claims: asClaims(run), reviews: new Map(), rules: [], variables: new Map() }, { cutoffMs: END, minBinPairs: 30, targetAgreement: 0.8 });
      for (const curve of decay.curves) {
        const bins = curve.bins.filter(b => b.n >= 30);
        // The same rule the app applies: agreement above the target at the limit means the limit is stricter than needed.
        const atLimit = interpolate(bins, limitMin * 60);
        if (atLimit !== null && atLimit > 0.8 + 0.05) {
          judged++;
          const truth = truthAgreement(run, curve.variable_key, limitMin * 60 * 1000);
          assert.ok(truth >= 0.8 - 0.05, `${hazard}/${curve.variable_key}@${limitMin}m: reports say ${atLimit.toFixed(2)} agree, truth only ${truth.toFixed(2)}`);
        }
      }
    }
  }
  assert.ok(judged >= 5, `exercised at least a few conclusive judgements (got ${judged})`);
});
