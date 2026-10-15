import test from 'node:test';
import assert from 'node:assert/strict';
import { planTasks, reasonsFor, POLICY_NOTE } from '../engine/tasks.js';

const card = (entity, patch = {}) => ({
  entity_key: entity, name: entity.toUpperCase(), variable_key: 'accessibility', scope_key: '', freshness: 'recent', comparison: null,
  age_seconds: 600, rule: { max_age_seconds: 3600 }, evidence_count: 2, verified_origins: 2, latest_report: { claim_id: 10 }, ...patch
});

test('a current, uncontested property needs no task', () => {
  assert.deepEqual(planTasks({ cards: [card('a')], incidentKey: 'inc' }), []);
});

test('a report that is only waiting for review is left to the review queue, not turned into a field check', () => {
  assert.deepEqual(reasonsFor(card('a', { freshness: 'unconfirmed', age_seconds: null })), []);
  assert.deepEqual(reasonsFor(card('a', { freshness: 'no_rule' })), []);
});

test('each need maps to the database reason code', () => {
  assert.deepEqual(reasonsFor(card('a', { freshness: 'missing', age_seconds: null })), ['NO_OBSERVATION']);
  assert.deepEqual(reasonsFor(card('a', { freshness: 'stale', age_seconds: 9000 })), ['OBSERVATION_AGE_EXCEEDS_RULE']);
  assert.deepEqual(reasonsFor(card('a', { comparison: { kind: 'disagreement', pending: false } })), ['COMPARABLE_DISAGREEMENT']);
  assert.deepEqual(reasonsFor(card('a', { comparison: { kind: 'possible_state_change', pending: false } })), ['RELEVANT_CHANGE_AFTER_OBSERVATION']);
  assert.deepEqual(reasonsFor(card('a', { freshness: 'unknown_time', age_seconds: null })), ['REPORTING_GAP']);
});

test('ordering: disagreement, then no report, then furthest past its limit, then change, then undated', () => {
  const tasks = planTasks({
    incidentKey: 'inc',
    cards: [
      card('gap', { freshness: 'unknown_time', age_seconds: null }),
      card('change', { comparison: { kind: 'possible_state_change', pending: false } }),
      card('mild', { freshness: 'stale', age_seconds: 4000 }),
      card('severe', { freshness: 'stale', age_seconds: 40000 }),
      card('none', { freshness: 'missing', age_seconds: null }),
      card('dispute', { comparison: { kind: 'disagreement', pending: true } })
    ]
  });
  assert.deepEqual(tasks.map(t => t.entity_key), ['dispute', 'none', 'severe', 'mild', 'change', 'gap']);
  assert.deepEqual(tasks.map(t => t.priority_rank), [1, 2, 3, 4, 5, 6]);
});

test('a task says what to confirm, why, and that the order is a rule rather than a model', () => {
  const [task] = planTasks({ incidentKey: 'inc', cards: [card('bridge', { freshness: 'stale', age_seconds: 7200 })], labelOf: () => 'Accessibility (roads)' });
  assert.match(task.required_observation, /Confirm the current accessibility \(roads\) of BRIDGE/);
  assert.match(task.required_observation, /past its freshness limit/);
  assert.equal(task.priority_factors.policy_note, POLICY_NOTE);
  assert.equal(task.priority_factors.age_ratio, 2);
  assert.equal(task.priority_factors.limit_seconds, 3600);
});

test('keys are stable, database-legal, and change when a newer report arrives', () => {
  const stale = { freshness: 'stale', age_seconds: 9000 };
  const first = planTasks({ incidentKey: 'sim-flood-1', cards: [card('a', stale)] })[0];
  const again = planTasks({ incidentKey: 'sim-flood-1', cards: [card('a', stale)] })[0];
  const later = planTasks({ incidentKey: 'sim-flood-1', cards: [card('a', { ...stale, latest_report: { claim_id: 11 } })] })[0];
  assert.equal(first.dedupe_key, again.dedupe_key);
  assert.equal(first.task_key, again.task_key);
  assert.notEqual(first.dedupe_key, later.dedupe_key);
  assert.match(first.task_key, /^[a-z0-9][a-z0-9_.:/-]{0,126}$/);
});

test('the same place in two incidents never collides', () => {
  const stale = card('a', { freshness: 'stale', age_seconds: 9000 });
  assert.notEqual(planTasks({ incidentKey: 'one', cards: [stale] })[0].task_key, planTasks({ incidentKey: 'two', cards: [stale] })[0].task_key);
});
