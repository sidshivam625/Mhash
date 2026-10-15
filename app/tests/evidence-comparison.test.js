import test from 'node:test';
import assert from 'node:assert/strict';
import { compareClaims, fuseResults } from '../features/evidence-comparison.js';

const base = { entity_key:'road-r12', variable_key:'accessibility', scope_key:'direction=eastbound', unit_key:null,
  value_text:'blocked', value_num:null, observed_start:'2026-10-14T05:00:00Z', observed_end:'2026-10-14T05:10:00Z',
  verified_origin_id:null, declared_origin_key:null };

test('conflict, later change and different scope stay distinct', () => {
  assert.equal(compareClaims(base,{...base,value_text:'open',observed_start:'2026-10-14T05:05:00Z'}).classification,'direct_contradiction');
  assert.equal(compareClaims(base,{...base,value_text:'open',observed_start:'2026-10-14T06:00:00Z',observed_end:'2026-10-14T06:10:00Z'}).classification,'possible_state_change');
  assert.equal(compareClaims(base,{...base,value_text:'open',scope_key:'direction=westbound'}).classification,'spatial_mismatch');
});

test('matching wording or declared origin does not count as independent confirmation', () => {
  const result = compareClaims({...base,declared_origin_key:'alert-1'},{...base,declared_origin_key:'alert-1'});
  assert.equal(result.classification,'compatible');
  assert.match(result.provenance,/not been verified/);
});

test('numeric differences are not silently called contradictions', () => {
  assert.equal(compareClaims({...base,value_num:12,value_text:null},{...base,value_num:13,value_text:null}).classification,'numerical_discrepancy');
});

test('fusion includes semantic-only hits and avoids duplicate copies of a hit', () => {
  const rows=fuseResults([{claim_id:1},{claim_id:2}],[{claim_id:2},{claim_id:3}],3);
  assert.deepEqual(rows.map(r=>r.claim_id),[2,1,3]);
  assert.deepEqual(rows[0].matched_by,['lexical','semantic']);
});
