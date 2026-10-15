-- Public features: settings, share cards, route plans, AI usage log and their privilege boundaries.
BEGIN;
SELECT test.set_clock('2026-10-14T10:15:00Z');

INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, visibility) VALUES ('pf-inc', 'Public feature incident', 'flood', 'synthetic', 'public');
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES
  ('pf-zone', 'evacuation_zone', 'Zone', 'synthetic'), ('pf-shelter', 'shelter', 'Shelter', 'synthetic'), ('pf-road', 'road', 'Road', 'synthetic');

-- settings
SELECT test.raises('an unknown time zone is rejected',
  $$INSERT INTO workspace.incident_settings(incident_id, time_zone) SELECT incident_id, 'Mars/Olympus' FROM core.incidents WHERE incident_key='pf-inc'$$, '23514');
SELECT test.raises('a silence factor outside 1-20 is rejected',
  $$INSERT INTO workspace.incident_settings(incident_id, time_zone, silence_factor) SELECT incident_id, 'Asia/Kolkata', 0 FROM core.incidents WHERE incident_key='pf-inc'$$, '23514');
INSERT INTO workspace.incident_settings(incident_id, time_zone) SELECT incident_id, 'Asia/Kolkata' FROM core.incidents WHERE incident_key='pf-inc';

-- share cards
CREATE TEMP TABLE pf_card AS SELECT incident_id FROM core.incidents WHERE incident_key='pf-inc';
SELECT test.raises('a card code must use the unambiguous alphabet',
  $$INSERT INTO workspace.share_cards(code, incident_id, as_of, items, fingerprint) SELECT 'FF-0OIL1abc', incident_id, ops.server_now(), '[{"a":1}]', repeat('a',64) FROM pf_card$$, '23514');
SELECT test.raises('a card needs at least one item',
  $$INSERT INTO workspace.share_cards(code, incident_id, as_of, items, fingerprint) SELECT 'FF-ABCD2345', incident_id, ops.server_now(), '[]', repeat('a',64) FROM pf_card$$, '23514');
SELECT test.raises('a card cannot go stale before it was made',
  $$INSERT INTO workspace.share_cards(code, incident_id, as_of, stale_by, items, fingerprint) SELECT 'FF-ABCD2345', incident_id, ops.server_now(), ops.server_now() - interval '1 minute', '[{"a":1}]', repeat('a',64) FROM pf_card$$, '23514');
INSERT INTO workspace.share_cards(code, incident_id, as_of, stale_by, items, fingerprint)
SELECT 'FF-ABCD2345', incident_id, ops.server_now(), ops.server_now() + interval '2 hours', '[{"entity_key":"pf-road"}]', repeat('a',64) FROM pf_card;
SELECT test.raises('a share card is a record of what was shown: it cannot be edited',
  $$UPDATE workspace.share_cards SET stale_by = NULL$$, '23000');
SELECT test.raises('a share card cannot be deleted', $$DELETE FROM workspace.share_cards$$, '23000');
SELECT test.raises('card codes are unique',
  $$INSERT INTO workspace.share_cards(code, incident_id, as_of, items, fingerprint) SELECT 'FF-ABCD2345', incident_id, ops.server_now(), '[{"a":1}]', repeat('b',64) FROM pf_card$$, '23505');

-- route plans
INSERT INTO workspace.route_plans(incident_id, from_entity_id, to_entity_id, method, length_m)
SELECT i.incident_id, z.entity_id, s.entity_id, 'corridor', 4200
FROM core.incidents i, core.entities z, core.entities s WHERE i.incident_key='pf-inc' AND z.entity_key='pf-zone' AND s.entity_key='pf-shelter';
SELECT test.raises('the same route cannot be planned twice for an incident',
  $$INSERT INTO workspace.route_plans(incident_id, from_entity_id, to_entity_id, method)
    SELECT i.incident_id, z.entity_id, s.entity_id, 'corridor' FROM core.incidents i, core.entities z, core.entities s WHERE i.incident_key='pf-inc' AND z.entity_key='pf-zone' AND s.entity_key='pf-shelter'$$, '23505');
SELECT test.raises('a route cannot start and end at the same place',
  $$INSERT INTO workspace.route_plans(incident_id, from_entity_id, to_entity_id, method)
    SELECT i.incident_id, z.entity_id, z.entity_id, 'corridor' FROM core.incidents i, core.entities z WHERE i.incident_key='pf-inc' AND z.entity_key='pf-zone'$$, '23514');
INSERT INTO workspace.route_segments(plan_id, seq, entity_id) SELECT p.plan_id, 1, e.entity_id FROM workspace.route_plans p, core.entities e WHERE e.entity_key='pf-road';
SELECT test.raises('a road appears once in a route',
  $$INSERT INTO workspace.route_segments(plan_id, seq, entity_id) SELECT p.plan_id, 2, e.entity_id FROM workspace.route_plans p, core.entities e WHERE e.entity_key='pf-road'$$, '23505');

-- privilege boundaries
SELECT test.raises_as('the public API role can create a card but cannot rewrite settings', 'ft_api',
  $$UPDATE workspace.incident_settings SET time_zone = 'UTC'$$, '42501');
SELECT test.raises_as('the analyst role cannot plan routes', 'ft_analyst',
  $$DELETE FROM workspace.route_segments$$, '42501');
SELECT test.raises_as('the public API role cannot edit the AI usage log', 'ft_api',
  $$UPDATE workspace.ai_usage SET outcome = 'x'$$, '42501');
SET LOCAL ROLE ft_api;
INSERT INTO workspace.ai_usage(feature, provider, model, outcome, latency_ms, input_tokens, output_tokens) VALUES ('explain', 'vertex', 'm', 'ok', 800, 120, 60);
INSERT INTO workspace.share_cards(code, incident_id, as_of, items, fingerprint) SELECT 'FF-EFGH6789', incident_id, ops.server_now(), '[{"a":1}]', repeat('c',64) FROM core.incidents WHERE incident_key='pf-inc';
RESET ROLE;
SELECT test.eq('usage rows hold counts and names, never content', (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='workspace' AND table_name='ai_usage' AND column_name IN ('prompt','response','content','text')), 0);
SELECT test.eq('usage was logged by the public role', (SELECT count(*)::int FROM workspace.ai_usage), 1);
ROLLBACK;
