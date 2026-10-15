-- Freshness, independence, review state, replay cutoffs and mode isolation, driven by the shared
-- fictional road/shelter fixture. Covers A01, A02, A03, A04, A10 and S12, S13, S15, S22, S23.
-- Times: scenario 10:00 IST = 04:30Z.
BEGIN;
SELECT test.set_clock('2026-10-14T04:00:00Z');
\i /db/fixtures/10_road_shelter_synthetic.sql

DO $$
DECLARE
  scope constant text := 'direction=eastbound;section=bridge approach';
  r record;
BEGIN
  -- A01: observed 10:00, received 10:04 => at receipt the age is already 4 minutes (not zero).
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T04:34:00Z', NULL, scope);
  PERFORM test.eq('A01 observation age on receipt = 4 min', r.observation_age, interval '4 minutes');
  PERFORM test.eq('A01 delivery delay = 4 min',            r.delivery_delay,   interval '4 minutes');
  PERFORM test.eq('A01 time since receipt = 0',            r.time_since_receipt, interval '0');
  PERFORM test.eq('A01 value',                             r.accepted_value_text, 'open');

  -- Viewed later the age keeps growing; delivery delay is a fixed property of that delivery.
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T04:50:00Z', NULL, scope);
  PERFORM test.eq('age at 10:20 = 20 min',          r.observation_age,   interval '20 minutes');
  PERFORM test.eq('delivery delay unchanged = 4 min', r.delivery_delay,  interval '4 minutes');
  PERFORM test.eq('time since receipt at 10:20 = 16 min', r.time_since_receipt, interval '16 minutes');

  -- A03 / S12 / S13: three republications at 10:22 neither refresh the age nor add independent support.
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T04:53:00Z', NULL, scope);
  PERFORM test.eq('A03 copies do not reset age (23 min at 10:23)', r.observation_age, interval '23 minutes');
  PERFORM test.eq('A03 one VERIFIED origin only',                  r.verified_origin_count, 1);
  PERFORM test.eq('A03 three copies are counted as unverified, not independent', r.unverified_claim_count, 3);

  -- A04: the 10:35 capacity update refreshes capacity only; the road keeps its own age.
  SELECT * INTO r FROM analysis.latest_observation('shelter-a','capacity_remaining','synthetic_scenario','2026-10-14T05:06:00Z');
  PERFORM test.eq('A04 capacity refreshed (age 2 min, value 18)', r.observation_age, interval '2 minutes');
  PERFORM test.eq('A04 capacity value', r.accepted_value_num, 18::double precision);
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T05:06:00Z', NULL, scope);
  PERFORM test.eq('A04 road access keeps its own age (36 min)', r.observation_age, interval '36 minutes');
END $$;

-- A10: an earlier cutoff excludes records that arrived later (river rise received 10:20 = 04:50Z).
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM analysis.latest_observation('river-gauge-1','river_trend','synthetic_scenario','2026-10-14T04:49:00Z');
  PERFORM test.ok('A10 river rise unknown before it arrived (10:19)', r.latest_accepted_claim_id IS NULL AND r.latest_received_claim_id IS NULL);
  SELECT * INTO r FROM analysis.latest_observation('river-gauge-1','river_trend','synthetic_scenario','2026-10-14T04:50:00Z');
  PERFORM test.eq('river rise known once received (10:20)', r.accepted_value_text, 'rising');
END $$;

-- Latest RECEIVED vs latest ACCEPTED: an unreviewed newer report adds uncertainty without becoming accepted evidence.
DO $$
DECLARE r record; scope constant text := 'direction=eastbound;section=bridge approach';
BEGIN
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T04:58:00Z', NULL, scope);
  PERFORM test.eq('pending field report is the latest received (10:25)', r.latest_received_observed_end, '2026-10-14T04:55:00Z'::timestamptz);
  PERFORM test.eq('but accepted evidence is still the 10:00 inspection',  r.accepted_observed_end,       '2026-10-14T04:30:00Z'::timestamptz);
  PERFORM test.eq('accepted value is still open',                         r.accepted_value_text, 'open');
END $$;

-- S17-ish: accepting the report is a recorded review event; the claim row never changes.
INSERT INTO analysis.review_events(reviewer_id, decision, claim_id, rationale)
SELECT a.actor_id, 'accept', c.claim_id, 'Verified by call-back to the observer (fictional)'
FROM ops.actors a, analysis.claims c JOIN core.records r ON r.record_id = c.record_id
WHERE a.actor_key = 'fixture-reviewer' AND r.logical_record_key = 'field-001';
DO $$
DECLARE r record; scope constant text := 'direction=eastbound;section=bridge approach';
BEGIN
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T04:58:00Z', NULL, scope);
  PERFORM test.eq('after review the blocked report becomes accepted evidence', r.accepted_value_text, 'blocked');
  PERFORM test.eq('and the old open report is retained as history',
                  (SELECT count(*)::int FROM analysis.claims c JOIN core.entities e USING (entity_id)
                    WHERE e.entity_key = 'road-r12' AND c.variable_key = 'accessibility'), 5);
END $$;
SELECT test.raises('claims are immutable (review state is derived, not edited)', $$UPDATE analysis.claims SET value_text = 'open'$$, '23000');

-- A02 / S15: an OLDER observation delivered LATER never replaces the newer one; it stays as history.
DO $$
DECLARE r record; scope constant text := 'direction=eastbound;section=bridge approach'; n_before int; n_after int;
BEGIN
  SELECT count(*) INTO n_before FROM analysis.claims;
  PERFORM pg_temp.add_claim('demo-transport-inspections','inspection-000','road-r12','accessibility','blocked',NULL,NULL,scope,
                            '2026-10-14T04:10:00Z','2026-10-14T05:10:00Z','inspection-000','inspection-000');
  SELECT count(*) INTO n_after FROM analysis.claims;
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','synthetic_scenario','2026-10-14T05:11:00Z', NULL, scope);
  PERFORM test.eq('A02 older observation arriving late does not become current', r.accepted_observed_end, '2026-10-14T04:55:00Z'::timestamptz);
  PERFORM test.eq('A02 and it is kept as history', n_after, n_before + 1);
END $$;

-- S22: modes are isolated. Synthetic evidence is invisible to live and to historical replay.
DO $$
DECLARE r record; scope constant text := 'direction=eastbound;section=bridge approach';
BEGIN
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','live',  '2030-01-01T00:00:00Z', NULL, scope);
  PERFORM test.ok('S22 live mode sees no synthetic evidence', r.latest_accepted_claim_id IS NULL AND r.latest_received_claim_id IS NULL);
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','local_replay', '2030-01-01T00:00:00Z', NULL, scope);
  PERFORM test.ok('S22 local replay sees no synthetic evidence', r.latest_accepted_claim_id IS NULL);
  SELECT * INTO r FROM analysis.latest_observation('road-r12','accessibility','retrospective_causal', '2030-01-01T00:00:00Z', NULL, scope);
  PERFORM test.ok('S22 retrospective mode sees no synthetic evidence', r.latest_accepted_claim_id IS NULL);
END $$;
SELECT test.raises('experimental mode must name its knowledge basis (no silent default)',
  $$SELECT * FROM analysis.latest_observation('road-r12','accessibility','experimental','2030-01-01T00:00:00Z')$$, '22023');
SELECT test.raises('a mode cannot be paired with a basis it does not use',
  $$SELECT * FROM core.records_known_at('live', now(), 'scenario_clock')$$, '22023');
SELECT test.raises('unknown mode rejected', $$SELECT * FROM core.records_known_at('god_mode', now())$$, '22023');

-- Historical availability replay needs a verified available_at; synthetic records have none, so nothing is "known".
SELECT test.eq('records without available_at are never known under historical availability',
  (SELECT count(*)::int FROM core.record_knowledge WHERE knowledge_basis = 'historical_availability'), 0);

-- Latest-known VERSION per logical record: a late-arriving older version cannot displace a newer one.
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode)
SELECT 'ver-ds', 'version test', org_id, 'live', 'event_driven' FROM core.organizations LIMIT 1;
SELECT test.set_clock('2026-10-14T07:00:00Z');
INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, source_updated_at, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, 'bulletin-1', 'v2', 'alert', 'live', '2026-10-14T06:30:00Z', 'unknown', '{}', repeat('1',64), 'n1' FROM core.datasets WHERE dataset_key = 'ver-ds';
SELECT test.set_clock('2026-10-14T07:10:00Z');
INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, source_updated_at, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, 'bulletin-1', 'v1', 'alert', 'live', '2026-10-14T06:00:00Z', 'unknown', '{}', repeat('2',64), 'n1' FROM core.datasets WHERE dataset_key = 'ver-ds';   -- older version, arrives later
SELECT test.eq('late older version does not displace the newer one',
  (SELECT version_key FROM core.current_versions_known_at('live', '2026-10-14T08:00:00Z') WHERE logical_record_key = 'bulletin-1'), 'v2');
SELECT test.eq('both versions are kept', (SELECT count(*)::int FROM core.records WHERE logical_record_key = 'bulletin-1'), 2);
SELECT test.eq('before the v2 arrived nothing was known (local-receipt cutoff)',
  (SELECT count(*)::int FROM core.records_known_at('live', '2026-10-14T06:59:00Z') WHERE logical_record_key = 'bulletin-1'), 0);

ROLLBACK;
