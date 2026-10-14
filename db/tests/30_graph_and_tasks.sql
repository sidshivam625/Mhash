-- Typed graph (bounded, replay-safe, no amplification) and verification-task policy.
-- Covers A05, A11, S17, S19-S21, A03/S18 (task dedupe) and the relevant-change path.
BEGIN;
SELECT test.set_clock('2026-10-14T04:00:00Z');
\i /db/fixtures/10_road_shelter_synthetic.sql

-- ---------------------------------------------------------------------------------------------
-- Relevant-change path: access-shelter-a --DEPENDS_ON--> road-r12 <--MAY_AFFECT-- river-gauge-1
-- ---------------------------------------------------------------------------------------------
CREATE TEMP TABLE n AS
SELECT e.entity_key AS k, analysis.node_of('entity', e.entity_id) AS node_id FROM core.entities e;

SELECT test.eq('both directions: decision, road and the river gauge that may affect it',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 3)), 3);
SELECT test.eq('outgoing only follows the dependency chain (decision -> road)',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 3, 200, 25, NULL, NULL, 'out')), 2);
SELECT test.eq('relation-type filter limits the path',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 3, 200, 25, NULL, ARRAY['DEPENDS_ON'])), 2);
SELECT test.eq('A05 an unrelated entity is not reached (no fabricated dependency)',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 6) h
     WHERE h.node_id = (SELECT node_id FROM n WHERE k='shelter-a')), 0);
SELECT test.eq('A10 replay: a cutoff before the relations were KNOWN finds nothing',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 3, 200, 25, '2026-10-14T03:00:00Z')), 1);
SELECT test.eq('replay at/after the knowledge time sees the path',
  (SELECT count(*)::int FROM analysis.neighborhood((SELECT node_id FROM n WHERE k='access-shelter-a'), 3, 200, 25, '2026-10-14T04:00:00Z')), 3);

-- ---------------------------------------------------------------------------------------------
-- A11: cycles and high fan-out stay bounded; no node is expanded twice.
-- ---------------------------------------------------------------------------------------------
INSERT INTO core.entities(entity_key, entity_type, name, data_mode)
SELECT 'cyc-' || g, 'other', 'cycle ' || g, 'synthetic' FROM generate_series(1,3) g;
INSERT INTO core.entities(entity_key, entity_type, name, data_mode)
SELECT 'spoke-' || g, 'other', 'spoke ' || g, 'synthetic' FROM generate_series(1,150) g;
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES ('hub', 'other', 'hub', 'synthetic');

INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
SELECT analysis.node_of('entity', a.entity_id), analysis.node_of('entity', b.entity_id), 'MAY_AFFECT', 'test'
FROM core.entities a JOIN core.entities b ON (a.entity_key, b.entity_key) IN (('cyc-1','cyc-2'), ('cyc-2','cyc-3'), ('cyc-3','cyc-1'));
SELECT test.eq('A11 a 3-cycle yields exactly 3 nodes, each once',
  (SELECT count(*)::int FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='cyc-1')), 6)), 3);
SELECT test.eq('A11 cycle nodes are distinct',
  (SELECT count(DISTINCT node_id)::int FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='cyc-1')), 6)), 3);

INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
SELECT analysis.node_of('entity', h.entity_id), analysis.node_of('entity', s.entity_id), 'MAY_AFFECT', 'test'
FROM core.entities h, core.entities s WHERE h.entity_key = 'hub' AND s.entity_key LIKE 'spoke-%';
SELECT test.eq('A11 per-node fan-out cap (10 requested) bounds the hub',
  (SELECT count(*)::int FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='hub')), 3, 1000, 10)), 11);
SELECT test.ok('A11 caller cannot exceed the hard fan-out ceiling (100) by asking for more',
  (SELECT count(*) FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='hub')), 3, 1000, 1000000)) <= 101);
SELECT test.ok('A11 node cap emits a truncation sentinel',
  EXISTS (SELECT 1 FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='hub')), 3, 5, 100) WHERE truncated));
SELECT test.ok('A11 node cap is respected (<= 5 real nodes)',
  (SELECT count(*) FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='hub')), 3, 5, 100) WHERE NOT truncated) <= 5);

-- ---------------------------------------------------------------------------------------------
-- Relation integrity (S20, S21)
-- ---------------------------------------------------------------------------------------------
SELECT test.raises('S20 duplicate live dependency rejected (cannot amplify support/tasks)',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
    SELECT from_node_id, to_node_id, relation_type, method FROM analysis.relations WHERE relation_type='DEPENDS_ON' LIMIT 1$$, '23505');
SELECT test.raises('relation type enforces allowed node kinds (DEPENDS_ON cannot start at a claim)',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
    SELECT analysis.node_of('claim', (SELECT min(claim_id) FROM analysis.claims)), analysis.node_of('entity', (SELECT min(entity_id) FROM core.entities)), 'DEPENDS_ON', 'x'$$, '23514');
SELECT test.raises('self relation rejected',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
    SELECT n, n, 'MAY_AFFECT', 'self' FROM (SELECT analysis.node_of('entity', min(entity_id)) AS n FROM core.entities) s$$, '23514');
SELECT test.raises('a "reviewed" relation needs a named reviewer',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method, quality_status)
    SELECT analysis.node_of('entity', a.entity_id), analysis.node_of('entity', b.entity_id), 'MAY_AFFECT', 'no-reviewer', 'reviewed'
    FROM core.entities a, core.entities b WHERE a.entity_key='cyc-1' AND b.entity_key='spoke-1'$$, '23514');
SELECT test.raises('unknown relation type rejected',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method)
    SELECT analysis.node_of('entity', a.entity_id), analysis.node_of('entity', b.entity_id), 'TELEPORTS_TO', 'x'
    FROM core.entities a, core.entities b WHERE a.entity_key='cyc-1' AND b.entity_key='spoke-1'$$, '23503');
SELECT test.raises('relation provenance cannot be rewritten', $$UPDATE analysis.relations SET method = 'forged'$$, '23000');
SELECT test.raises('relations cannot be deleted', $$DELETE FROM analysis.relations$$, '23000');
-- A retraction is allowed exactly once, and it frees the slot for a corrected edge.
UPDATE analysis.relations SET known_to = '2026-10-14T04:30:00Z'
 WHERE method = 'test'
   AND from_node_id = analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key = 'cyc-1'))
   AND to_node_id   = analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key = 'cyc-2'));
SELECT test.raises('a retracted relation cannot be retracted again',
  $$UPDATE analysis.relations SET known_to = '2026-10-14T05:00:00Z' WHERE known_to IS NOT NULL$$, '23000');
SELECT test.eq('a retracted relation is invisible to a current traversal',
  (SELECT count(*)::int FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='cyc-1')), 6, 200, 25, NULL, NULL, 'out')), 1);
SELECT test.eq('but still visible to a replay cutoff before the retraction',
  (SELECT count(*)::int FROM analysis.neighborhood(analysis.node_of('entity', (SELECT entity_id FROM core.entities WHERE entity_key='cyc-1')), 6, 200, 25, '2026-10-14T04:10:00Z', NULL, 'out')), 3);

-- ---------------------------------------------------------------------------------------------
-- Verification tasks (A03/S18 dedupe, S17 real resolution, S19 transitions)
-- ---------------------------------------------------------------------------------------------
INSERT INTO analysis.verification_tasks(task_key, dedupe_key, entity_id, variable_key, run_mode, required_observation,
                                        reason_codes, priority_policy, priority_rank, desired_observation_after)
SELECT 'verify-r12-001', 'road-r12|accessibility|RELEVANT_CHANGE_AFTER_OBSERVATION|gauge-obs-001', entity_id, 'accessibility',
       'synthetic_scenario', 'Inspect the eastbound bridge approach after the river rise',
       ARRAY['CRITICAL_DEPENDENCY_NEEDS_RECONFIRMATION'], 'decision_impact_v1', 1, '2026-10-14T04:48:00Z'
FROM core.entities WHERE entity_key = 'road-r12';

SELECT test.raises('A03/S18 the same need cannot create a second task',
  $$INSERT INTO analysis.verification_tasks(task_key, dedupe_key, entity_id, variable_key, run_mode, required_observation, priority_policy)
    SELECT 'verify-r12-dup', 'road-r12|accessibility|RELEVANT_CHANGE_AFTER_OBSERVATION|gauge-obs-001', entity_id, 'accessibility', 'synthetic_scenario', 'dup', 'decision_impact_v1'
    FROM core.entities WHERE entity_key='road-r12'$$, '23505');
SELECT test.raises('S17 a client cannot mark a task resolved directly',
  $$UPDATE analysis.verification_tasks SET status = 'resolved'$$, '23514');
SELECT test.raises('S19 illegal transition proposed -> reviewed',
  $$UPDATE analysis.verification_tasks SET status = 'reviewed'$$, '23514');
SELECT test.raises('task definition (what must be observed) cannot be rewritten',
  $$UPDATE analysis.verification_tasks SET required_observation = 'nothing needed'$$, '23000');
SELECT test.raises('tasks cannot be deleted', $$DELETE FROM analysis.verification_tasks$$, '23000');

UPDATE analysis.verification_tasks SET status = 'assigned',    assigned_role = 'responder';
UPDATE analysis.verification_tasks SET status = 'in_progress';
UPDATE analysis.verification_tasks SET status = 'submitted';
UPDATE analysis.verification_tasks SET status = 'reviewed';
SELECT test.eq('legitimate walk through the workflow reaches reviewed', (SELECT status FROM analysis.verification_tasks), 'reviewed');
SELECT test.raises('acknowledgement/review is not resolution: no resolution record, no resolved status',
  $$UPDATE analysis.verification_tasks SET status = 'resolved'$$, '23514');

-- Wrong evidence: reviewed capacity of the SHELTER does not resolve the ROAD access task.
DO $$
DECLARE rv bigint; t bigint;
BEGIN
  SELECT task_id INTO t FROM analysis.verification_tasks;
  INSERT INTO analysis.review_events(reviewer_id, decision, task_id, rationale)
    SELECT actor_id, 'resolve', t, 'attempt with the wrong property' FROM ops.actors WHERE actor_key='fixture-reviewer' RETURNING review_id INTO rv;
  INSERT INTO analysis.review_evidence(review_id, claim_id)
    SELECT rv, c.claim_id FROM analysis.claims c JOIN core.entities e USING (entity_id) WHERE e.entity_key='shelter-a' LIMIT 1;
  INSERT INTO analysis.task_resolutions(task_id, review_id, resolution_kind) VALUES (t, rv, 'evidence');
  BEGIN
    UPDATE analysis.verification_tasks SET status = 'resolved' WHERE task_id = t;
    RAISE EXCEPTION 'FAIL - S17 resolution accepted evidence about the wrong property';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'ok - S17 reviewed evidence for a different entity/property cannot resolve the task';
  END;
  RAISE EXCEPTION 'rollback-this-attempt' USING ERRCODE = 'P0002';   -- discard the wrong-evidence resolution row
EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
END $$;

-- Too-early evidence: the 10:00 inspection predates the required observation window (after 10:18).
DO $$
DECLARE rv bigint; t bigint;
BEGIN
  SELECT task_id INTO t FROM analysis.verification_tasks;
  INSERT INTO analysis.review_events(reviewer_id, decision, task_id, rationale)
    SELECT actor_id, 'resolve', t, 'attempt with stale evidence' FROM ops.actors WHERE actor_key='fixture-reviewer' RETURNING review_id INTO rv;
  INSERT INTO analysis.review_evidence(review_id, claim_id)
    SELECT rv, c.claim_id FROM analysis.claims c JOIN core.records r USING (record_id) WHERE r.logical_record_key = 'inspection-001';
  INSERT INTO analysis.task_resolutions(task_id, review_id, resolution_kind) VALUES (t, rv, 'evidence');
  BEGIN
    UPDATE analysis.verification_tasks SET status = 'resolved' WHERE task_id = t;
    RAISE EXCEPTION 'FAIL - S17 stale evidence resolved the task';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'ok - S17 evidence older than the required observation time cannot resolve the task';
  END;
  RAISE EXCEPTION 'rollback-this-attempt' USING ERRCODE = 'P0002';
EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
END $$;

-- A resolution must cite a 'resolve' review of THIS task.
DO $$
DECLARE rv bigint; t bigint;
BEGIN
  SELECT task_id INTO t FROM analysis.verification_tasks;
  INSERT INTO analysis.review_events(reviewer_id, decision, claim_id, rationale)
    SELECT a.actor_id, 'accept', (SELECT min(claim_id) FROM analysis.claims), 'an accept review, not a resolution'
    FROM ops.actors a WHERE a.actor_key='fixture-reviewer' RETURNING review_id INTO rv;
  BEGIN
    INSERT INTO analysis.task_resolutions(task_id, review_id, resolution_kind) VALUES (t, rv, 'documented_other');
    RAISE EXCEPTION 'FAIL - an unrelated review was accepted as a resolution';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'ok - a resolution must cite a resolve-review of the same task';
  END;
  RAISE EXCEPTION 'rollback-this-attempt' USING ERRCODE = 'P0002';
EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
END $$;

-- Correct path: a reviewer accepts the 10:25 field observation as evidence addressing the task.
DO $$
DECLARE rv bigint; t bigint;
BEGIN
  SELECT task_id INTO t FROM analysis.verification_tasks;
  INSERT INTO analysis.review_events(reviewer_id, decision, task_id, rationale)
    SELECT actor_id, 'resolve', t, 'Field observation after the river rise addresses the requirement' FROM ops.actors WHERE actor_key='fixture-reviewer' RETURNING review_id INTO rv;
  INSERT INTO analysis.review_evidence(review_id, claim_id)
    SELECT rv, c.claim_id FROM analysis.claims c JOIN core.records r USING (record_id) WHERE r.logical_record_key = 'field-001';
  INSERT INTO analysis.task_resolutions(task_id, review_id, resolution_kind) VALUES (t, rv, 'evidence');
  UPDATE analysis.verification_tasks SET status = 'resolved' WHERE task_id = t;
END $$;
SELECT test.eq('legitimate resolution through reviewed evidence succeeds', (SELECT status FROM analysis.verification_tasks), 'resolved');
SELECT test.raises('resolved is terminal', $$UPDATE analysis.verification_tasks SET status = 'in_progress'$$, '23514');
SELECT test.raises('reviews are append-only', $$DELETE FROM analysis.review_events$$, '23000');

ROLLBACK;
