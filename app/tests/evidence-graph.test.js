import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidenceGraph } from '../features/evidence-graph.js';

const base = { entity_key: 'bridge', name: 'Bridge', variable_key: 'status', scope_key: '', unit_key: null,
  observed_start: '2026-10-16T08:00:00Z', observed_end: '2026-10-16T08:30:00Z', scenario_received_at: '2026-10-16T08:45:00Z', review_state: 'accepted' };
const graph = evidence => buildEvidenceGraph({ evidence, links: [], entities: [{ entity_key: 'bridge', name: 'Bridge' }], cutoff: '2026-10-16T09:00:00Z' });

test('overlapping independent categorical reports disagree, while later observations may show change', () => {
  const result = graph([
    { ...base, claim_id: 1, source: 'Agency A', value_text: 'open' },
    { ...base, claim_id: 2, source: 'Agency B', value_text: 'closed' },
    { ...base, claim_id: 3, source: 'Agency C', value_text: 'open', observed_start: '2026-10-16T07:00:00Z', observed_end: '2026-10-16T07:30:00Z' }
  ]);
  assert.equal(result.summary.disagrees, 1);
  assert.equal(result.summary.possible_changes, 1);
  assert.equal(result.summary.matching_reports, 0);
});

test('shared declared origin does not become independent agreement', () => {
  const result = graph([
    { ...base, claim_id: 1, source: 'Agency A', value_text: 'open', declared_origin_key: 'wire-1' },
    { ...base, claim_id: 2, source: 'Agency B', value_text: 'open', declared_origin_key: 'wire-1' }
  ]);
  assert.equal(result.summary.shared_declared_origin, 1);
  assert.equal(result.summary.matching_reports, 0);
});

test('recent arrival uses the knowledge cutoff, and rejected reports do not appear', () => {
  const result = graph([
    { ...base, claim_id: 1, source: 'Agency A', value_text: 'open', scenario_received_at: '2026-10-16T08:45:00Z' },
    { ...base, claim_id: 2, source: 'Agency B', value_text: 'closed', scenario_received_at: '2026-10-16T02:00:00Z' },
    { ...base, claim_id: 3, source: 'Agency C', value_text: 'closed', review_state: 'rejected' }
  ]);
  assert.equal(result.summary.reports, 2);
  assert.equal(result.summary.new_reports, 1);
  assert.equal(result.nodes.find(node => node.id === 'claim:2').is_new, false);
});

test('flagged report pairs remain in a bounded whole-incident view', () => {
  const evidence = Array.from({ length: 12 }, (_, index) => ({ ...base, claim_id: index + 1, source: `Feed ${index}`, value_text: 'open',
    scenario_received_at: `2026-10-16T08:${String(index).padStart(2, '0')}:00Z` }));
  evidence[0].value_text = 'blocked';
  const result = buildEvidenceGraph({ evidence, links: [], entities: [{ entity_key: 'bridge', name: 'Bridge' }],
    cutoff: '2026-10-16T09:00:00Z', limit: 6, priorityClaimIds: [1, 2] });
  assert(result.nodes.some(node => node.id === 'claim:1'));
  assert(result.nodes.some(node => node.id === 'claim:2'));
  assert.equal(result.summary.reports, 6);
  assert(result.summary.disagrees >= 1);
});
