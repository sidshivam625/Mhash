import test from 'node:test';
import assert from 'node:assert/strict';
import { decodePolyline, googleRoute, evaluateRoute, roadStatus } from '../features/routes.js';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const road = (k, o = {}) => ({ id: `${k}|accessibility|`, entity_key: k, name: k, variable_key: 'accessibility', variable_name: 'Accessibility', state: 'fresh', value: 'open',
  observed_end: '2026-10-14T11:30:00Z', age_seconds: 1800, stale_at: '2026-10-14T14:30:00Z', limit_seconds: 10800, source: 'Official', conflict: null, claim_id: 1, ...o });

test('google polyline decoding matches the documented example', () => {
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepEqual(pts.map(p => [p[0], p[1]]), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  assert.throws(() => decodePolyline('_p~iF~ps|U_'));
});

test('road wording maps to closed / restricted / open without guessing', () => {
  assert.equal(roadStatus('blocked'), 'closed'); assert.equal(roadStatus('closed'), 'closed');
  assert.equal(roadStatus('restricted to emergency traffic'), 'restricted'); assert.equal(roadStatus('open'), 'open');
  assert.equal(roadStatus('unknown thing'), 'other');
});

test('the route names its weakest evidence and never says safe', () => {
  const items = [road('Bridge Road', { age_seconds: 3 * 3600, state: 'stale', observed_end: '2026-10-14T09:00:00Z' }), road('Hill Road')];
  const r = evaluateRoute({ route: { method: 'corridor', roads: [{ entity_key: 'Hill Road', name: 'Hill Road' }, { entity_key: 'Bridge Road', name: 'Bridge Road' }] }, items, tz: 'UTC', nowMs: NOW });
  assert.equal(r.weakest.name, 'Bridge Road');
  assert.ok(r.lines.some(l => /relies on a road report 3 h old \(Bridge Road, 09:00 UTC\)/.test(l)));
  assert.ok(!JSON.stringify(r).match(/\bsafe\b/i) || /not a safety assessment/.test(r.note));
  assert.ok(!r.lines.join(' ').match(/\bsafe\b/i));
});

test('closures, restrictions and unreported roads are called out separately', () => {
  const items = [road('A', { value: 'blocked' }), road('B', { value: 'restricted' })];
  const r = evaluateRoute({ route: { method: 'google', covered_fraction: 0.6, roads: ['A', 'B', 'C'].map(k => ({ entity_key: k, name: k })) }, items, tz: 'UTC', nowMs: NOW });
  assert.deepEqual(r.summary, { closed: 1, restricted: 1, stale: 0, no_report: 1, total: 3 });
  assert.ok(r.lines.includes('No report at all for C.'));
  assert.ok(r.lines.some(l => /Only 60% of this route runs along roads we track/.test(l)));
});

test('a stale closure says it may have changed', () => {
  const r = evaluateRoute({ route: { method: 'corridor', roads: [{ entity_key: 'A', name: 'A' }] }, items: [road('A', { value: 'blocked', state: 'stale', age_seconds: 5 * 3600, observed_end: '2026-10-14T07:00:00Z' })], tz: 'UTC', nowMs: NOW });
  assert.match(r.lines[0], /may have changed/);
});

test('an empty route says we have no road evidence', () => {
  const r = evaluateRoute({ route: { method: 'corridor', roads: [] }, items: [], tz: 'UTC', nowMs: NOW });
  assert.match(r.lines[0], /track no roads/); assert.equal(r.weakest, null);
});

test('google client sends the key in a header, asks for a minimal field mask, and fails cleanly', async () => {
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ routes: [{ polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' }, distanceMeters: 1234 }] }) }; };
  const out = await googleRoute({ apiKey: 'k', from: { lat: 1, lng: 2 }, to: { lat: 3, lng: 4 }, fetchImpl: ok });
  assert.equal(out.distance_m, 1234); assert.equal(out.points.length, 2);
  assert.equal(seen.init.headers['X-Goog-Api-Key'], 'k'); assert.ok(!seen.url.includes('k='));
  assert.match(seen.init.headers['X-Goog-FieldMask'], /encodedPolyline/);
  await assert.rejects(googleRoute({ apiKey: '', from: {}, to: {} }), /not set/);
  await assert.rejects(googleRoute({ apiKey: 'k', from: {}, to: {}, fetchImpl: async () => ({ ok: false }) }), e => e.status === 503 && e.message === 'The routing service could not plan this trip.');
  await assert.rejects(googleRoute({ apiKey: 'k', from: {}, to: {}, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) }), e => e.status === 404);
});
