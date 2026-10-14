import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCode, normalizeCode, CODE_PATTERN, chooseItems, freeze, staleBy, compareCard, renderCardSvg, STRINGS } from '../features/cards.js';

const T0 = Date.parse('2026-10-14T04:45:00Z');   // 10:15 in Asia/Kolkata
const item = (k, o = {}) => ({ id: `${k}|accessibility|`, entity_key: k, name: k, variable_key: 'accessibility', variable_name: 'Accessibility', state: 'fresh', value: 'open', raw_value: 'open',
  claim_id: 1, observed_end: '2026-10-14T04:30:00Z', limit_seconds: 10800, stale_at: '2026-10-14T07:30:00Z', source: 'Official', ...o });

test('codes are unambiguous, match the database rule, and forgive typing/OCR slips', () => {
  for (let i = 0; i < 200; i++) assert.match(makeCode(), CODE_PATTERN);
  assert.equal(normalizeCode('ff-abcd2345'), 'FF-ABCD2345');
  assert.equal(normalizeCode('see FF ABCD 2345 pls'), 'FF-ABCD2345');
  assert.equal(normalizeCode('FF-ABCDO345'), null);   // O is not in the alphabet: a misread, not a different valid code
  assert.equal(normalizeCode('hello'), null);
});

test('a card goes stale when its first fresh item does, rounded down to the configured step', () => {
  const frozen = [item('a', { stale_at: '2026-10-14T07:17:00Z' }), item('b', { stale_at: '2026-10-14T09:00:00Z' }), item('c', { state: 'stale', stale_at: null })].map(freeze);
  assert.equal(new Date(staleBy(frozen, T0, 5)).toISOString(), '2026-10-14T07:15:00.000Z');
  assert.equal(staleBy([item('c', { state: 'stale', stale_at: null })].map(freeze), T0, 5), null);
  assert.equal(staleBy([freeze(item('d', { stale_at: '2026-10-14T04:46:00Z' }))], T0, 30), T0);   // never before as-of
});

test('only requested places with evidence are chosen, fresh first, capped', () => {
  const items = [item('a', { state: 'stale' }), item('b'), item('c', { state: 'no_report', value: null }), item('u', { state: 'unconfirmed', value: null }), item('z')];
  assert.deepEqual(chooseItems(items, { entityKeys: ['a', 'b', 'c', 'u'], max: 5 }).map(i => i.entity_key), ['b', 'a']);
  assert.equal(chooseItems(items, { entityKeys: ['a', 'b', 'z'], max: 1 }).length, 1);
});

test('comparing an old card with the present names what changed', () => {
  const card = { code: 'FF-ABCD2345', as_of: new Date(T0).toISOString(), stale_by: new Date(T0 + 2 * 3600e3).toISOString(), items: [item('bridge'), item('hill'), item('camp')].map(freeze) };
  const live = [item('bridge', { value: 'closed', raw_value: 'closed', observed_end: '2026-10-14T06:00:00Z' }), item('hill'), item('camp', { state: 'stale' })];
  const r = compareCard(card, live, { tz: 'Asia/Kolkata', nowMs: T0 + 3 * 3600e3 });
  assert.equal(r.state, 'changed'); assert.equal(r.changed.length, 2); assert.equal(r.unchanged, 1);
  assert.match(r.headline, /This is our 10:15 IST card\. 2 of 3 items have changed since\./);
  assert.deepEqual(r.changed.map(c => c.kind).sort(), ['changed', 'went_stale']);
});

test('a temporal change in the live picture is not a dispute, and an old dispute is not new', () => {
  const card = { code: 'FF-ABCD2345', as_of: new Date(T0).toISOString(), stale_by: null, items: [freeze(item('a', { conflict: { kind: 'possible_state_change', values: [] } })), freeze(item('b', { conflict: { kind: 'disagreement', values: [] } }))] };
  const live = [item('a', { conflict: { kind: 'possible_state_change', values: [] } }), item('b', { conflict: { kind: 'disagreement', values: [] } })];
  assert.equal(compareCard(card, live, { tz: 'UTC', nowMs: T0 + 60000 }).state, 'unchanged');
  assert.equal(compareCard({ ...card, items: [freeze(item('a'))] }, [item('a', { conflict: { kind: 'disagreement', values: [] } })], { tz: 'UTC', nowMs: T0 + 60000 }).changed[0].kind, 'disputed');
});

test('an unchanged card past its expected stale time still says it should be checked', () => {
  const card = { code: 'FF-ABCD2345', as_of: new Date(T0).toISOString(), stale_by: new Date(T0 + 3600e3).toISOString(), items: [freeze(item('a'))] };
  const r = compareCard(card, [item('a')], { tz: 'UTC', nowMs: T0 + 2 * 3600e3 });
  assert.equal(r.state, 'past_limit'); assert.match(r.headline, /should be checked/);
});

test('the image prints as-of and stale-by times in the incident time zone, embeds a QR, and escapes everything', () => {
  const card = { code: 'FF-ABCD2345', language: 'en', as_of: new Date(T0).toISOString(), stale_by: '2026-10-14T06:45:00.000Z', items: [freeze(item('Bridge <b>Road</b> & "Co"', { value: 'closed' }))] };
  const svg = renderCardSvg(card, { incidentName: 'River flood', tz: 'Asia/Kolkata', url: 'https://example.org/c/FF-ABCD2345' });
  assert.match(svg, /As of 10:15 IST/); assert.match(svg, /Likely stale by about 12:15 IST/);
  assert.match(svg, /FF-ABCD2345/); assert.match(svg, /<path d="M/);
  assert.ok(!svg.includes('<b>')); assert.match(svg, /&lt;b&gt;Road&lt;\/b&gt; &amp; &quot;Co&quot;/);
  assert.ok(!/\sstyle=|<script|onload|href=/i.test(svg));
});

test('every supported language has every phrase, and localised cards render', () => {
  const keys = Object.keys(STRINGS.en);
  for (const [lang, table] of Object.entries(STRINGS)) assert.deepEqual(Object.keys(table).sort(), [...keys].sort(), lang);
  const card = { code: 'FF-ABCD2345', language: 'ja', as_of: new Date(T0).toISOString(), stale_by: '2026-10-14T06:45:00.000Z', items: [freeze(item('橋'))] };
  assert.match(renderCardSvg(card, { incidentName: '洪水', tz: 'Asia/Tokyo', url: 'https://example.org/c/x' }), /時点の情報/);
});
