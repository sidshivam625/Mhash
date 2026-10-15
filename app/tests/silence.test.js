import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySilence, medianGapSeconds } from '../features/silence.js';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const at = h => new Date(NOW - h * 3600e3).toISOString();
const item = (name, o = {}) => ({ id: `${name}|accessibility|`, entity_key: name, name, variable_key: 'accessibility', variable_name: 'Accessibility', state: 'stale', value: 'open', limit_seconds: 3 * 3600, ...o });
const act = (name, times, datasets = ['official']) => ({ entity_key: name, variable_key: 'accessibility', scope_key: '', times: times.map(at), datasets });
const feed = (key, receivedHoursAgo, extra = {}) => ({ dataset_key: key, source: `${key} feed`, cadence_seconds: 3600, reports: 9, received: receivedHoursAgo.map(at), ...extra });
const base = { cutoffMs: NOW, tz: 'UTC', factor: 3, defaultSeconds: 21600, limit: 20 };

test('median gap needs at least two gaps', () => {
  assert.equal(medianGapSeconds([at(1), at(2)]), null);
  assert.equal(medianGapSeconds([at(1), at(2), at(3)]), 3600);
});

test('nobody has reported while the feeds are healthy = nothing_reported, with the last known value', () => {
  const r = classifySilence({ ...base, items: [item('Bridge Road')], activity: { items: [act('Bridge Road', [5.3])], feeds: [feed('official', [0.2, 1.2, 2.2])], health: new Map() } });
  assert.equal(r.silent[0].cause, 'nothing_reported');
  assert.match(r.silent[0].text, /no one has reported Accessibility since 06:42 UTC/);
  assert.equal(r.silent[0].last_value, 'open');
});

test('when the feed itself stopped, the silence is attributed to the feed', () => {
  const r = classifySilence({ ...base, items: [item('Bridge Road')], activity: { items: [act('Bridge Road', [5.3])], feeds: [feed('official', [5.0, 6.0, 7.0])], health: new Map() } });
  assert.equal(r.silent[0].cause, 'source_down');
  assert.match(r.silent[0].text, /feed that normally covers it .* has itself gone quiet/);
  assert.match(r.silent[0].text, /may be a feed problem rather than a quiet place/);
});

test('a failing collector is reported as failing even when it reported recently', () => {
  const r = classifySilence({ ...base, items: [item('Bridge Road')], activity: { items: [act('Bridge Road', [5.3])], feeds: [feed('official', [0.1, 1.1, 2.1])], health: new Map([['official', 'collector_failing']]) } });
  assert.equal(r.silent[0].cause, 'source_down'); assert.match(r.silent[0].text, /collector is failing/);
});

test('an item past its limit but within its own usual rhythm is not silent', () => {
  const r = classifySilence({ ...base, items: [item('Gauge', { limit_seconds: 3600 })], activity: { items: [act('Gauge', [3, 6, 9, 12])], feeds: [feed('official', [0.1, 1.1, 2.1])], health: new Map() } });
  assert.equal(r.silent.length, 0);   // reports every 3 h; 3 h of quiet is normal for it
});

test('fresh items are never listed; never-reported items are, and can invite a contribution', () => {
  const r = classifySilence({
    ...base, items: [item('Fresh', { state: 'fresh' }), item('Nobody', { state: 'no_report', value: null })],
    activity: { items: [], feeds: [], health: new Map() }, contributable: new Set(['Nobody|accessibility'])
  });
  assert.deepEqual(r.silent.map(s => s.cause), ['never_reported']);
  assert.deepEqual(r.silent[0].contribute, { entity_key: 'Nobody', variable_key: 'accessibility' });
  assert.ok(!/safe/i.test(r.silent[0].text));
});

test('longest silence comes first and the list is capped', () => {
  const items = ['a', 'b', 'c'].map(n => item(n)), a = { items: [act('a', [6]), act('b', [9]), act('c', [7])], feeds: [feed('official', [0.2, 1.2, 2.2])], health: new Map() };
  const r = classifySilence({ ...base, items, activity: a, limit: 2 });
  assert.deepEqual(r.silent.map(s => s.entity_key), ['b', 'c']); assert.equal(r.total, 3);
});
