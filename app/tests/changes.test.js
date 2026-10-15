import test from 'node:test';
import assert from 'node:assert/strict';
import { diffItems, sinceBounds, changeHeadline } from '../features/changes.js';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const item = (id, o = {}) => ({ id, entity_key: id, name: id, variable_key: 'accessibility', variable_name: 'Accessibility', state: 'fresh',
  value: 'open', raw_value: 'open', claim_id: 1, observed_end: '2026-10-14T08:50:00Z', age_seconds: 600, expired: false, conflict: null, ...o });
const opts = { tz: 'UTC', nowMs: NOW };

test('a changed value is reported with both values and both times', () => {
  const r = diffItems([item('bridge')], [item('bridge', { value: 'closed', raw_value: 'closed', claim_id: 2, observed_end: '2026-10-14T10:40:00Z' })], opts);
  assert.equal(r.changes[0].kind, 'changed');
  assert.match(r.changes[0].text, /was open \(08:50 UTC\), now closed \(10:40 UTC\)/);
  assert.equal(r.changes[0].was_state, 'fresh');
  assert.equal(r.changes[0].was_observed_end, '2026-10-14T08:50:00Z');
  assert.equal(r.changes[0].observed_end, '2026-10-14T10:40:00Z');
});

test('an item that only got older is "gone stale", not "changed"', () => {
  const r = diffItems([item('road')], [item('road', { state: 'stale', age_seconds: 4 * 3600 })], opts);
  assert.deepEqual(r.changes.map(c => c.kind), ['went_stale']);
  assert.match(r.changes[0].text, /Nothing newer has arrived/);
});

test('expiry, first reports, disputes and re-confirmations are separate kinds', () => {
  const before = [item('a'), item('b', { state: 'no_report', value: null, raw_value: null, claim_id: null, observed_end: null }), item('c'), item('d')];
  const after = [item('a', { expired: true }), item('b'), item('c', { conflict: { kind: 'disagreement', values: [] } }), item('d', { claim_id: 9, observed_end: '2026-10-14T11:00:00Z' })];
  const r = diffItems(before, after, opts);
  assert.deepEqual(r.changes.map(c => c.kind), ['conflict', 'expired', 'new', 'reconfirmed']);
});

test('small numeric drift below the threshold is not a change', () => {
  const r = diffItems([item('g', { raw_value: 3.0, value: '3 m' })], [item('g', { raw_value: 3.04, value: '3.04 m' })], { ...opts, numericMinPct: 2 });
  assert.equal(r.changes.length, 0); assert.equal(r.unchanged, 1);
  assert.equal(diffItems([item('g', { raw_value: 3.0 })], [item('g', { raw_value: 3.5 })], opts).changes.length, 1);
});

test('unchanged items are only counted; the headline says nothing changed when nothing did', () => {
  const r = diffItems([item('a'), item('b')], [item('a'), item('b')], opts);
  assert.equal(r.changes.length, 0);
  assert.match(changeHeadline(r, { tz: 'UTC', sinceMs: NOW - 3 * 3600e3, nowMs: NOW }), /nothing has changed/);
});

test('since-time bounds: future rejected, long absences clamped to the lookback window', () => {
  assert.ok(sinceBounds({ sinceMs: NOW + 1000, nowMs: NOW, maxLookbackHours: 72 }).error);
  assert.ok(sinceBounds({ sinceMs: NaN, nowMs: NOW, maxLookbackHours: 72 }).error);
  const b = sinceBounds({ sinceMs: NOW - 10 * 86400e3, nowMs: NOW, maxLookbackHours: 72 });
  assert.equal(b.clamped, true); assert.equal(b.since, NOW - 72 * 3600e3);
});
