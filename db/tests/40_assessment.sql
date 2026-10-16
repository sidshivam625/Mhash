-- Assessment versions: evidence must be KNOWN by the cutoff and readable by the mode; no free-floating
-- trust percentage; idempotent re-evaluation; live clock is not a parameter. Covers A07-ish lifecycle
-- separation, A10, S22, S23.
BEGIN;
SELECT test.set_clock('2026-10-14T04:00:00Z');
\i /db/fixtures/10_road_shelter_synthetic.sql

CREATE TEMP TABLE ids AS
SELECT (SELECT entity_id FROM core.entities WHERE entity_key='road-r12') AS road,
       (SELECT entity_id FROM core.entities WHERE entity_key='access-shelter-a') AS decision,
       (SELECT c.claim_id FROM analysis.claims c JOIN core.records r USING (record_id) WHERE r.logical_record_key='inspection-001') AS c_insp,
       (SELECT c.claim_id FROM analysis.claims c JOIN core.records r USING (record_id) WHERE r.logical_record_key='gauge-obs-001') AS c_river,
       (SELECT c.claim_id FROM analysis.claims c JOIN core.records r USING (record_id) WHERE r.logical_record_key='field-001') AS c_field;

-- The deterministic baseline output for the 10:25 evaluation (04:55Z): old evidence + a relevant change after it.
INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff,
        rule_version, input_hash, flags, reason_codes, latest_accepted_claim_id, observation_age_seconds, delivery_delay_seconds, independent_origin_count)
SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:55:00Z', '2026-10-14T04:55:00Z',
       'rules-v1', repeat('a',64), ARRAY['needs_reconfirmation'], ARRAY['RELEVANT_CHANGE_AFTER_OBSERVATION'], c_insp, 1500, 240, 1
FROM ids;
INSERT INTO analysis.assessment_evidence(assessment_id, claim_id, role)
SELECT a.assessment_id, i.c_insp, 'latest_accepted' FROM analysis.assessment_versions a, ids i;
INSERT INTO analysis.assessment_evidence(assessment_id, claim_id, role)
SELECT a.assessment_id, i.c_river, 'trigger' FROM analysis.assessment_versions a, ids i;
INSERT INTO analysis.assessment_decisions(assessment_id, decision_entity_id) SELECT a.assessment_id, i.decision FROM analysis.assessment_versions a, ids i;
SELECT test.eq('assessment cites exactly its two evidence claims', (SELECT count(*)::int FROM analysis.assessment_evidence), 2);
SELECT test.eq('assessment names the affected decision', (SELECT count(*)::int FROM analysis.assessment_decisions), 1);
SELECT test.eq('probability stays NULL for a rule assessment', (SELECT probability_current_state FROM analysis.assessment_versions), NULL::double precision);

-- A10 / S23: evidence that arrived AFTER the cutoff cannot be cited (the 10:27 field report).
SELECT test.raises('S23 evidence known after the cutoff is rejected',
  $$INSERT INTO analysis.assessment_evidence(assessment_id, claim_id, role)
    SELECT a.assessment_id, i.c_field, 'context' FROM analysis.assessment_versions a, ids i$$, '23514');

-- S22: a live assessment may not cite synthetic evidence (modes are separate, not just labelled).
INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
SELECT road, 'accessibility', 'live', 'local_receipt', '2026-10-14T04:00:00Z', '2026-10-14T04:00:00Z', 'rules-v1', repeat('b',64) FROM ids;
SELECT test.raises('S22 live assessment cannot use synthetic evidence',
  $$INSERT INTO analysis.assessment_evidence(assessment_id, claim_id, role)
    SELECT a.assessment_id, i.c_insp, 'context' FROM analysis.assessment_versions a, ids i WHERE a.run_mode = 'live'$$, '23514');

-- The live clock is not a request parameter.
SELECT test.raises('S22 a live assessment cannot be evaluated in the future',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT road, 'accessibility', 'live', 'local_receipt', '2026-10-14T09:00:00Z', '2026-10-14T04:00:00Z', 'rules-v1', repeat('c',64) FROM ids$$, '23514');
SELECT test.raises('a mode cannot be paired with another mode''s knowledge basis',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT road, 'accessibility', 'live', 'scenario_clock', '2026-10-14T04:00:00Z', '2026-10-14T04:00:00Z', 'rules-v1', repeat('d',64) FROM ids$$, '23503');
SELECT test.raises('evidence cutoff cannot be after evaluation time',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:00:00Z', '2026-10-14T05:00:00Z', 'rules-v1', repeat('e',64) FROM ids$$, '23514');

-- No manufactured trust percentage.
SELECT test.raises('a probability needs calibrated status',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash, probability_current_state)
    SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:00:00Z', '2026-10-14T04:00:00Z', 'rules-v1', repeat('f',64), 0.83 FROM ids$$, '23514');
SELECT test.raises('probability must be within [0,1]',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash, probability_current_state, calibration_status)
    SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:00:00Z', '2026-10-14T04:00:00Z', 'rules-v1', repeat('9',64), 1.7, 'calibrated' FROM ids$$, '23514');

-- Idempotent re-evaluation: same evidence set + same rule version => same assessment, not a duplicate.
SELECT test.raises('A14 re-running the same evaluation does not create a second version',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:55:00Z', '2026-10-14T04:55:00Z', 'rules-v1', repeat('a',64) FROM ids$$, '23505');

-- A new rule version is a NEW assessment and the old one remains (version history).
INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash, supersedes_assessment_id)
SELECT road, 'accessibility', 'synthetic_scenario', 'scenario_clock', '2026-10-14T04:55:00Z', '2026-10-14T04:55:00Z', 'rules-v2', repeat('a',64),
       (SELECT assessment_id FROM analysis.assessment_versions WHERE rule_version = 'rules-v1' AND run_mode = 'synthetic_scenario') FROM ids;
SELECT test.eq('old and new rule versions coexist', (SELECT count(*)::int FROM analysis.assessment_versions WHERE run_mode = 'synthetic_scenario'), 2);
SELECT test.raises('assessments are append-only', $$UPDATE analysis.assessment_versions SET flags = '{}'$$, '23000');
SELECT test.raises('assessment evidence is append-only', $$DELETE FROM analysis.assessment_evidence$$, '23000');

-- Freshness thresholds must state their basis.
SELECT test.raises('threshold basis is mandatory and constrained',
  $$INSERT INTO analysis.freshness_rules(variable_key, max_age_seconds, threshold_basis, rule_version) VALUES ('accessibility', 900, 'gut_feeling', 'rules-v1')$$, '23514');
INSERT INTO analysis.freshness_rules(variable_key, entity_type, max_age_seconds, threshold_basis, rule_version, notes)
VALUES ('accessibility', 'road', 900, 'expert_assumption', 'rules-v1', 'Road access in a rising-river scenario'),
       ('capacity_remaining', 'shelter', 600, 'expert_assumption', 'rules-v1', 'Capacity changes faster than location');
SELECT test.eq('different properties carry different thresholds',
  (SELECT count(DISTINCT max_age_seconds)::int FROM analysis.freshness_rules WHERE rule_version = 'rules-v1'), 2);

-- Coverage is against a defined inventory only.
INSERT INTO analysis.coverage_inventories(inventory_key, incident_id, layer, description)
SELECT 'demo-road-access', incident_id, 'road_access', 'Roads that serve shelters (fictional)' FROM core.incidents WHERE incident_key = 'demo-flood-01';
INSERT INTO analysis.inventory_members(inventory_id, entity_id, variable_key, criticality)
SELECT inv.inventory_id, i.road, 'accessibility', 'critical' FROM analysis.coverage_inventories inv, ids i;
SELECT test.eq('inventory member stored with its criticality', (SELECT criticality FROM analysis.inventory_members), 'critical');
SELECT test.raises('inventory weights must be positive',
  $$INSERT INTO analysis.inventory_members(inventory_id, entity_id, variable_key, weight)
    SELECT inv.inventory_id, e.entity_id, 'capacity_remaining', 0 FROM analysis.coverage_inventories inv, core.entities e WHERE e.entity_key = 'shelter-a'$$, '23514');
-- Gap view: inventory members with no accepted observation at a given cutoff, derived from the same inventory.
SELECT test.eq('an inventory member with no observation yet is a visible gap at an early cutoff',
  (SELECT count(*)::int FROM analysis.inventory_members m
    WHERE NOT EXISTS (SELECT 1 FROM analysis.latest_observation('road-r12', m.variable_key, 'synthetic_scenario', '2026-10-14T04:00:00Z', NULL,
                                                                  'direction=eastbound;section=bridge approach') lo
                       WHERE lo.latest_accepted_claim_id IS NOT NULL)), 1);

ROLLBACK;
