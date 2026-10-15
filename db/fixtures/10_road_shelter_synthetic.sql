-- FICTIONAL scenario fixture (data_mode = synthetic). Not real observations of any place.
-- Drives backend assertions, interface fixtures and the demo replay. Do NOT connect these entities to
-- the DART scientific experiment. Times are the handoff's replay table (10:00 IST = 04:30Z).
--
--   event                                  observed   received (scenario clock)
--   E1 road R12 reports open                10:00      10:04
--   E2 shelter A reports 82 spaces          10:05      10:06
--   E3 river rise                           10:18      10:20
--   E4 three publications copy E1           10:00      10:22
--   E5 field observer reports blocked       10:25      10:27   (public source: pending review)
--   E8 shelter A reports 18 spaces          10:34      10:35

INSERT INTO ops.actors(actor_key, kind, role_key, display_name) VALUES
  ('fixture-admin',    'system', 'admin',    'Fixture loader'),
  ('fixture-reviewer', 'human',  'reviewer', 'Fictional reviewer'),
  ('fixture-engine',   'service','engine',   'Fictional engine worker')
ON CONFLICT (actor_key) DO NOTHING;

INSERT INTO core.organizations(org_key, name, kind, authority_class, notes) VALUES
  ('demo-transport-authority', 'Demo Transport Authority (fictional)', 'synthetic', 'synthetic', 'Fictional'),
  ('demo-shelter-ops',         'Demo Shelter Operations (fictional)',  'synthetic', 'synthetic', 'Fictional'),
  ('demo-river-agency',        'Demo River Agency (fictional)',        'synthetic', 'synthetic', 'Fictional'),
  ('demo-news',                'Demo News Desk (fictional)',           'synthetic', 'synthetic', 'Fictional'),
  ('demo-field-observers',     'Demo Field Observers (fictional)',     'synthetic', 'synthetic', 'Fictional')
ON CONFLICT (org_key) DO NOTHING;

INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, visibility, description) VALUES
  ('demo-flood-01', 'Demo flood (fictional replay scenario)', 'flood', 'synthetic', 'public', 'Fictional road/shelter replay')
ON CONFLICT (incident_key) DO NOTHING;

INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, requires_review, timestamp_semantics)
SELECT v.k, v.t, o.org_id, 'synthetic', v.um, v.rr, 'scenario times; receipt is the scenario clock'
FROM (VALUES
  ('demo-transport-inspections', 'Demo road inspections',  'demo-transport-authority', 'event_driven', false),
  ('demo-shelter-counts',        'Demo shelter counts',    'demo-shelter-ops',         'event_driven', false),
  ('demo-river-gauge',           'Demo river gauge',       'demo-river-agency',        'scheduled',    false),
  ('demo-news-copies',           'Demo news republications','demo-news',               'event_driven', false),
  ('demo-field-reports',         'Demo field observer reports','demo-field-observers', 'manual',       true)
) AS v(k, t, org, um, rr)
JOIN core.organizations o ON o.org_key = v.org
ON CONFLICT (dataset_key) DO NOTHING;

-- The places are fictional, but they sit on real ground (the Brahmaputra valley near Guwahati) so the satellite map has imagery to show.
-- (They used to sit at 0.1 N 0.1 E, which is open ocean: the map there says "Map data not yet available". 12_demo_scenario_on_land.sql moves databases seeded earlier.)
INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis) VALUES
  ('road-r12',          'road',                 'Road R12 (fictional)',     'synthetic', ST_SetSRID(ST_MakeLine(ST_MakePoint(91.700,26.200), ST_MakePoint(91.710,26.205)), 4326), 'prepared_demo_asset'),
  ('shelter-a',         'shelter',              'Shelter A (fictional)',    'synthetic', ST_SetSRID(ST_MakePoint(91.712,26.207), 4326), 'prepared_demo_asset'),
  ('river-gauge-1',     'station',              'River gauge 1 (fictional)','synthetic', ST_SetSRID(ST_MakePoint(91.705,26.198), 4326), 'prepared_demo_asset'),
  ('access-shelter-a',  'decision_requirement', 'Access to Shelter A',      'synthetic', NULL, NULL)
ON CONFLICT (entity_key) DO NOTHING;

INSERT INTO core.entity_incidents(entity_id, incident_id)
SELECT e.entity_id, i.incident_id FROM core.entities e, core.incidents i
WHERE i.incident_key = 'demo-flood-01' AND e.entity_key IN ('road-r12','shelter-a','river-gauge-1','access-shelter-a')
ON CONFLICT DO NOTHING;

-- Helper (session-local): one record + one claim, scenario-clock receipt. Returns the claim id.
CREATE FUNCTION pg_temp.add_claim(
  p_dataset text, p_key text, p_entity text, p_var text, p_text text, p_num double precision, p_unit text,
  p_scope text, p_obs timestamptz, p_recv timestamptz, p_declared_origin text, p_verified_origin text,
  p_kind text DEFAULT 'state') RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE d core.datasets; rid bigint; cid bigint; oid bigint;
BEGIN
  SELECT * INTO d FROM core.datasets WHERE dataset_key = p_dataset;
  INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                           observed_start, observed_end, observed_time_quality, scenario_received_at,
                           payload, content_sha256, normalization_version)
  VALUES (d.dataset_id, (SELECT entity_id FROM core.entities WHERE entity_key = p_entity), p_key, 'v1', p_kind, 'synthetic',
          p_obs, p_obs, 'exact', p_recv, jsonb_build_object('fixture', true, 'key', p_key),
          encode(sha256(convert_to(p_key, 'UTF8')), 'hex'), 'fixture-1')
  RETURNING record_id INTO rid;
  IF p_verified_origin IS NOT NULL THEN
    INSERT INTO analysis.origins(origin_key, description, verified, verification_method, verified_by)
    VALUES (p_verified_origin, 'fixture origin', true, 'fixture:explicit_inspection_id', (SELECT actor_id FROM ops.actors WHERE actor_key = 'fixture-admin'))
    ON CONFLICT (origin_key) DO NOTHING;
    SELECT origin_id INTO oid FROM analysis.origins WHERE origin_key = p_verified_origin;
  END IF;
  INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, scope_key, value_num, value_text, unit_key,
                              declared_origin_key, verified_origin_id)
  VALUES (rid, (SELECT entity_id FROM core.entities WHERE entity_key = p_entity), p_var, 'observation', p_scope,
          p_num, p_text, p_unit, p_declared_origin, oid)
  RETURNING claim_id INTO cid;
  RETURN cid;
END $$;

DO $$
DECLARE
  scope text := 'direction=eastbound;section=bridge approach';
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; c5 bigint; c6 bigint; c7 bigint; c8 bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM core.records WHERE logical_record_key = 'inspection-001') THEN
    RAISE NOTICE 'road/shelter scenario already loaded; skipping';
    RETURN;
  END IF;
  -- E1: independent, verified origin 'inspection-001'
  c1 := pg_temp.add_claim('demo-transport-inspections','inspection-001','road-r12','accessibility','open',NULL,NULL, scope,
                          '2026-10-14T04:30:00Z','2026-10-14T04:34:00Z','inspection-001','inspection-001');
  -- E2: capacity 82
  c2 := pg_temp.add_claim('demo-shelter-counts','count-001','shelter-a','capacity_remaining',NULL,82,'count','',
                          '2026-10-14T04:35:00Z','2026-10-14T04:36:00Z',NULL,'shelter-count-001');
  -- E3: river rise
  c3 := pg_temp.add_claim('demo-river-gauge','gauge-obs-001','river-gauge-1','river_trend','rising',NULL,NULL,'',
                          '2026-10-14T04:48:00Z','2026-10-14T04:50:00Z',NULL,'gauge-001', 'event');
  -- E4: three republications of the SAME inspection; they only DECLARE the origin (untrusted)
  c4 := pg_temp.add_claim('demo-news-copies','news-copy-1','road-r12','accessibility','open',NULL,NULL,scope,'2026-10-14T04:30:00Z','2026-10-14T04:52:00Z','inspection-001',NULL,'document');
  c5 := pg_temp.add_claim('demo-news-copies','news-copy-2','road-r12','accessibility','open',NULL,NULL,scope,'2026-10-14T04:30:00Z','2026-10-14T04:52:00Z','inspection-001',NULL,'document');
  c6 := pg_temp.add_claim('demo-news-copies','news-copy-3','road-r12','accessibility','open',NULL,NULL,scope,'2026-10-14T04:30:00Z','2026-10-14T04:52:00Z','inspection-001',NULL,'document');
  -- E5: field observer says blocked; public source => pending review
  c7 := pg_temp.add_claim('demo-field-reports','field-001','road-r12','accessibility','blocked',NULL,NULL,scope,
                          '2026-10-14T04:55:00Z','2026-10-14T04:57:00Z',NULL,NULL);
  -- E8: capacity 18 (refreshes capacity ONLY)
  c8 := pg_temp.add_claim('demo-shelter-counts','count-002','shelter-a','capacity_remaining',NULL,18,'count','',
                          '2026-10-14T05:04:00Z','2026-10-14T05:05:00Z',NULL,'shelter-count-002');

  -- Domain dependencies prepared by the scenario author (reviewed), and provenance copies (declared, unreviewed).
  INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method, quality_status, reviewed_by, rule_version, evidence)
  VALUES
   (analysis.node_of('entity',(SELECT entity_id FROM core.entities WHERE entity_key='access-shelter-a')),
    analysis.node_of('entity',(SELECT entity_id FROM core.entities WHERE entity_key='road-r12')),
    'DEPENDS_ON','prepared_demo_access_requirement','reviewed',(SELECT actor_id FROM ops.actors WHERE actor_key='fixture-reviewer'),'dependencies-v1','{"basis":"fictional"}'),
   (analysis.node_of('entity',(SELECT entity_id FROM core.entities WHERE entity_key='river-gauge-1')),
    analysis.node_of('entity',(SELECT entity_id FROM core.entities WHERE entity_key='road-r12')),
    'MAY_AFFECT','prepared_demo_hydrology','reviewed',(SELECT actor_id FROM ops.actors WHERE actor_key='fixture-reviewer'),'dependencies-v1','{"basis":"fictional"}');
  INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method, rule_version)
  SELECT analysis.node_of('claim', f), analysis.node_of('claim', c1), 'DERIVED_FROM', 'declared_origin', 'provenance-v1'
  FROM unnest(ARRAY[c4, c5, c6]) AS f;
END $$;
