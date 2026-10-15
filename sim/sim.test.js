import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRun, summarize, HAZARDS, PRESETS } from './generate.js';
import { VOCAB, TICK } from './kit.js';

const END = Date.parse('2026-10-15T12:00:00Z');
const strip = run => JSON.stringify({ reports: run.reports, truth: [...run.w.segments], entities: run.w.entities });
const run = (hazard, presetName = 'rich', seed = 42) => buildRun({ hazard, presetName, seed, endMs: END });

test('same hazard, preset, seed and end time give an identical world and identical reports', async () => {
  for (const hazard of Object.keys(HAZARDS)) assert.equal(strip(await run(hazard)), strip(await run(hazard)));
});

test('a different seed gives a different world', async () => {
  for (const hazard of Object.keys(HAZARDS)) assert.notEqual(strip(await run(hazard, 'rich', 1)), strip(await run(hazard, 'rich', 2)));
});

test('every report respects time: nothing is observed after it was received, nothing outside the timeline', async () => {
  for (const hazard of Object.keys(HAZARDS)) for (const preset of PRESETS) {
    const { w, reports } = await run(hazard, preset);
    for (const r of reports) {
      assert.ok(r.emit >= w.t0 && r.emit <= w.tEnd, `${r.key} outside timeline`);
      for (const c of r.claims) {
        assert.ok(c.obsStart <= c.obsEnd, `${r.key} inverted observation interval`);
        assert.ok(c.obsEnd < r.emit, `${r.key} observed after it was received`);
      }
    }
  }
});

test('values are valid for their variable (vocabulary, finite, in range)', async () => {
  for (const hazard of Object.keys(HAZARDS)) for (const preset of PRESETS) {
    const { reports } = await run(hazard, preset);
    for (const r of reports) for (const c of r.claims) {
      if (VOCAB[c.variable]) assert.ok(VOCAB[c.variable].includes(c.value), `${r.key} ${c.variable}=${c.value}`);
      else { assert.ok(Number.isFinite(c.value) && c.value >= 0, `${r.key} ${c.variable}=${c.value}`); if (c.variable === 'containment_percent') assert.ok(c.value <= 100); }
    }
  }
});

test('copies never gain verified independence and always point at an earlier original', async () => {
  const { reports } = await run('wildfire');
  const byKey = new Map(reports.map(r => [r.key, r]));
  const copies = reports.filter(r => r.copyOf);
  assert.ok(copies.length > 0);
  for (const c of copies) {
    const orig = byKey.get(c.copyOf);
    assert.ok(orig && orig.emit < c.emit, 'copy precedes its original');
    assert.equal(c.originVerified, false);
    assert.equal(c.declared, orig.originKey);
  }
  for (const r of reports.filter(x => x.source === 'citizen')) assert.equal(r.originVerified, false);
});

test('report keys and verified origins are unique per observation', async () => {
  const { reports } = await run('flood');
  assert.equal(new Set(reports.map(r => r.key)).size, reports.length);
  assert.ok(reports.filter(r => r.source === 'official').every(r => r.originVerified && r.originKey));
});

test('density presets change coverage the way their names say', async () => {
  for (const hazard of Object.keys(HAZARDS)) {
    const rich = summarize(await run(hazard, 'rich')), sparseS = summarize(await run(hazard, 'sparse_structured')), sparseU = summarize(await run(hazard, 'sparse_unstructured'));
    const n = s => Number(s.inventory_with_structured_claim.split('/')[0]);
    assert.ok(n(sparseS) < n(rich), `${hazard}: sparse_structured should cover fewer items with structured data`);
    assert.ok(sparseU.by_source.news < rich.by_source.news, `${hazard}: sparse_unstructured should have fewer free-text posts`);
    assert.ok(sparseU.by_source.sitrep_narrative <= rich.by_source.sitrep_narrative);
    assert.ok(sparseS.by_source.news > rich.by_source.news, `${hazard}: sparse_structured leans on free text`);
  }
});

test('outages remove a source for part of the timeline', async () => {
  const { w, reports } = await run('wildfire', 'degraded');
  const from = w.t0 + 0.35 * (w.tEnd - w.t0), to = w.t0 + 0.70 * (w.tEnd - w.t0);
  assert.equal(reports.filter(r => r.source === 'official' && r.emit >= from && r.emit < to).length, 0);
});

test('ground truth segments are contiguous and cover the whole timeline', async () => {
  for (const hazard of Object.keys(HAZARDS)) {
    const { w } = await run(hazard);
    for (const [k, segs] of w.segments) {
      assert.equal(segs[0].from, w.t0, k);
      for (let i = 1; i < segs.length; i++) { assert.equal(segs[i].from, segs[i - 1].to, k); assert.notEqual(segs[i].value, segs[i - 1].value, `${k} has a no-op segment`); }
      assert.equal(segs.at(-1).to, w.tEnd + TICK, k);
    }
  }
});

test('each hazard is dynamic and keeps its own physics', async () => {
  const wf = (await run('wildfire')).w, area = wf.segments.get(`${wf.fire?.key ?? wf.entities.find(e => e.type === 'hazard_event').key}|fire_area_acres`);
  assert.ok(area.every((s, i) => i === 0 || s.value >= area[i - 1].value), 'fire area never shrinks');
  for (const hazard of Object.keys(HAZARDS)) {
    const { w } = await run(hazard);
    const roads = w.entities.filter(e => e.type === 'road');
    assert.ok(roads.some(x => w.changes(x.key, 'accessibility').length > 0), `${hazard}: no road ever changes state`);
    for (const z of w.entities.filter(e => e.type === 'evacuation_zone')) {
      const seq = w.segments.get(`${z.key}|evacuation_status`).map(s => s.value), lifted = seq.indexOf('lifted');
      if (lifted >= 0) assert.equal(lifted, seq.length - 1, `${hazard}: ${z.key} changes after the order is lifted`);
    }
  }
  const t = (await run('tsunami')).w;
  for (const z of t.entities.filter(e => e.type === 'evacuation_zone')) {
    const seq = t.segments.get(`${z.key}|tsunami_warning_level`).map(s => s.value), c = seq.indexOf('cancelled');
    if (c >= 0) assert.equal(c, seq.length - 1, 'a cancelled tsunami warning comes back');
  }
});

test('regions are respected and nothing impersonates a real organization', async () => {
  const boxes = { wildfire: [[-121.3, -119.9], [38, 39.3], 'United States'], tsunami: [[141, 143.8], [37.9, 39.1], 'Japan'], flood: [[91, 92.5], [25.7, 26.7], 'India'] };
  for (const [hazard, [lons, lats, country]] of Object.entries(boxes)) {
    const { w } = await run(hazard);
    assert.ok(w.profile.region.includes(country));
    const coords = e => e.geometry.type === 'Point' ? [e.geometry.coordinates] : e.geometry.type === 'LineString' ? e.geometry.coordinates : e.geometry.coordinates[0];
    for (const e of w.entities) for (const [lon, lat] of coords(e)) assert.ok(lon >= lons[0] && lon <= lons[1] && lat >= lats[0] && lat <= lats[1], `${hazard} ${e.name} outside region`);
    for (const [, name] of Object.values(w.profile.orgs)) assert.match(name, /\(simulated\)/);
  }
});
