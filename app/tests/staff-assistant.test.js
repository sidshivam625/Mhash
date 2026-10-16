import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaffAssistant, toolsForRole } from '../features/staff-assistant.js';

const analyst = { role: 'analyst' }, responder = { role: 'responder' };
const comparison = { kind: 'disagreement', pending: true, claim_ids: [17, 19] };
const card = { entity_key: 'bridge-1', name: 'North bridge', variable_key: 'status', scope_key: '',
  latest_report: { value_text: 'closed', observed_end: '2026-10-16T08:00:00Z', claim_id: 19 },
  current: null, freshness: 'unconfirmed', comparison };
const workspace = {
  permitted(user, _key, roles) { if (!roles.includes(user.role)) throw new Error('forbidden'); },
  overview: async () => ({ cutoff: '2026-10-16T09:00:00Z', cards: [card], entities: [{ entity_key: 'bridge-1', name: 'North bridge' }] }),
  checks: async () => [{ task_id: 7, entity_key: 'bridge-1', name: 'North bridge', required_observation: 'Recheck whether the crossing is open.',
    reason_codes: ['conflict'], reason_descriptions: { conflict: 'Reports disagree' } }],
  tasks: async () => ({ tasks: [], reasons: {} }),
  sources: async () => [{ dataset_key: 'old-feed', title: 'Old feed', health: 'collector_failing', last_success_at: null },
    { dataset_key: 'good-feed', title: 'Good feed', health: 'ok', last_success_at: '2026-10-16T08:00:00Z' }]
};
const assistant = createStaffAssistant({ workspace });

test('role catalog limits analyst diagnostics to analysts', async () => {
  assert(toolsForRole(analyst.role).some(tool => tool.name === 'get_model_context'));
  assert(!toolsForRole(responder.role).some(tool => tool.name === 'get_model_context'));
  await assert.rejects(assistant.execute('get_source_gaps', {}, { key: 'flood', user: responder }), /unavailable/);
});

test('disagreement questions return report IDs and a comparison action', async () => {
  const result = await assistant.ask({ key: 'flood', user: analyst, question: 'Which reports disagree?' });
  assert.deepEqual(result.calls, ['get_disagreements']);
  assert.deepEqual(result.widgets[0].evidence_ids, [17, 19]);
  assert.equal(result.widgets[0].data.cards[0].comparison.pending, true);
});

test('responder questions show assigned check and its explanation', async () => {
  const result = await assistant.ask({ key: 'flood', user: responder, question: 'Why does North bridge need checking?' });
  assert.deepEqual(result.calls, ['get_field_checks']);
  assert.match(result.answer, /Reports disagree/);
  assert.equal(result.widgets[0].data.checks[0].task_id, 7);
});

test('source gaps exclude feeds marked healthy', async () => {
  const result = await assistant.execute('get_source_gaps', {}, { key: 'flood', user: analyst });
  assert.deepEqual(result.widgets[0].data.sources.map(row => row.dataset_key), ['old-feed']);
});

test('unsupported questions do not return unrelated checks', async () => {
  const result = await assistant.ask({ key: 'flood', user: responder, question: 'What is the weather tomorrow?' });
  assert.deepEqual(result.calls, []);
  assert.match(result.answer, /could not match/);
});
