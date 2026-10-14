-- ML module: causal feature policy, time-safe snapshots, labels, model runs, predictions.
-- Covers P01-P06 and the prediction storage contract. All numbers below are TEST STAND-INS, not DART data.
BEGIN;
SELECT test.set_clock('2026-10-14T06:00:00Z');
\i /db/fixtures/20_dart_21418_inventory.sql
\i /db/fixtures/30_dart_experiment_definitions.sql

SELECT test.eq('experiment definitions exist, no run exists', (SELECT count(*)::int FROM ml.target_definitions) * 100 + (SELECT count(*)::int FROM ml.model_runs), 200);
SELECT test.eq('no prediction exists before a model has run', (SELECT count(*)::int FROM ml.predictions), 0);
SELECT test.eq('the DART file is only LISTED, never assumed downloaded',
               (SELECT availability_status FROM core.data_assets WHERE asset_key = 'dart-21418-meter-txt'), 'listed_only');

-- Stand-in archive: raw water column (causal_ok) AND a future-fitted tide field in the same source row.
INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                         observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version, quality_flags)
SELECT d.dataset_id, e.entity_id, 'row-' || to_char(t, 'YYYYMMDD"T"HH24MI'), 'v1', 'measurement', 'archive', t, t, 'exact',
       jsonb_build_object('extra_field', 'preserved-unverified'), encode(sha256(convert_to(t::text, 'UTF8')), 'hex'), 'n1',
       ARRAY['extra_field_unverified']
FROM core.datasets d, core.entities e,
     unnest(ARRAY['2011-03-01T00:00:00Z','2011-03-01T00:15:00Z','2011-03-01T00:30:00Z','2011-03-01T00:45:00Z','2011-03-11T06:00:00Z']::timestamptz[]) t
WHERE d.dataset_key = 'noaa-dart-21418-20110301-20110320' AND e.entity_key = 'dart-station-21418';
INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, normalization_version, aggregation)
SELECT record_id, 'water_column_height', 5800 + extract(epoch FROM observed_end - '2011-03-01'::timestamptz) / 1000.0, 'm', 'n1', 'instantaneous' FROM core.records WHERE data_mode = 'archive';
INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, normalization_version)
SELECT record_id, 'dart_fitted_tide', 5800.0, 'm', 'n1' FROM core.records WHERE data_mode = 'archive';
SELECT test.eq('the unexplained extra field is preserved but not interpreted (no variable invented)',
  (SELECT count(*)::int FROM core.records WHERE payload ? 'extra_field' AND 'extra_field_unverified' = ANY (quality_flags)), 5);

-- ---------------------------------------------------------------------------------------------
-- P02: future-fitted data cannot reach a causal feature
-- ---------------------------------------------------------------------------------------------
SELECT test.raises('P02 causal feature on the published fitted tide is rejected',
  $$INSERT INTO ml.feature_definitions(feature_key, variable_key, unit_key, transformation, causal_policy) VALUES ('bad-tide','dart_fitted_tide','m','{"op":"last_value"}','causal')$$, '23514');
SELECT test.raises('P02 causal feature that DEPENDS on the residual is rejected',
  $$INSERT INTO ml.feature_definitions(feature_key, variable_key, depends_on_variables, unit_key, transformation, causal_policy)
    VALUES ('bad-resid','water_column_height', ARRAY['dart_residual'], 'm','{"op":"minus_fit"}','causal')$$, '23514');
INSERT INTO ml.feature_definitions(feature_key, variable_key, unit_key, transformation, causal_policy)
VALUES ('retro-tide','dart_fitted_tide','m','{"op":"last_value"}','retrospective');
SELECT test.ok('P02 the same variable is allowed when explicitly retrospective',
  EXISTS (SELECT 1 FROM ml.feature_definitions WHERE feature_key = 'retro-tide'));
SELECT test.raises('P02 causal series refuses a retrospective-only variable',
  $$SELECT * FROM ml.series_as_of('dart-station-21418','dart_fitted_tide','retrospective_causal','2011-03-02T00:00:00Z')$$, '23514');
SELECT test.ok('P02 ...but an explicitly retrospective request is possible',
  (SELECT count(*) FROM ml.series_as_of('dart-station-21418','dart_fitted_tide','retrospective_causal','2011-03-02T00:00:00Z', NULL, NULL, false)) > 0);

-- ---------------------------------------------------------------------------------------------
-- P01: past-only series and sealed snapshots
-- ---------------------------------------------------------------------------------------------
SELECT test.eq('P01 series at 00:30 contains only rows observed by then',
  (SELECT count(*)::int FROM ml.series_as_of('dart-station-21418','water_column_height','retrospective_causal','2011-03-01T00:30:00Z')), 3);
SELECT test.eq('P01 the event-day row (2011-03-11) is invisible to an early origin',
  (SELECT count(*)::int FROM ml.series_as_of('dart-station-21418','water_column_height','retrospective_causal','2011-03-01T00:30:00Z') WHERE observed_at >= '2011-03-11'), 0);
SELECT test.eq('archive data is invisible to local replay (its ingestion time is 2026, not 2011)',
  (SELECT count(*)::int FROM ml.series_as_of('dart-station-21418','water_column_height','local_replay','2030-01-01T00:00:00Z')), 0);
SELECT test.eq('archive data without verified available_at is unknown to historical-availability replay',
  (SELECT count(*)::int FROM ml.series_as_of('dart-station-21418','water_column_height','historical_replay','2030-01-01T00:00:00Z')), 0);

INSERT INTO ml.feature_snapshots(snapshot_key, run_mode, knowledge_basis, causal_only, input_cutoff, mapping_version, bin_rule, axes)
VALUES ('snap-early', 'retrospective_causal', 'observation_time', true, '2011-03-01T00:30:00Z', 'map-v1', 'irregular_events', '{"X":["time_bin","entity","feature"]}');
SELECT test.raises('P01 a value observed after the snapshot cutoff cannot be added',
  $$INSERT INTO ml.snapshot_inputs(snapshot_id, value_id)
    SELECT s.snapshot_id, v.value_id FROM ml.feature_snapshots s, core.record_values v JOIN core.records r USING (record_id)
    WHERE s.snapshot_key='snap-early' AND v.variable_key='water_column_height' AND r.logical_record_key LIKE 'row-20110311%'$$, '23514');
SELECT test.raises('P02 the future-fitted tide cannot join a causal snapshot even from an eligible row',
  $$INSERT INTO ml.snapshot_inputs(snapshot_id, value_id)
    SELECT s.snapshot_id, v.value_id FROM ml.feature_snapshots s, core.record_values v JOIN core.records r USING (record_id)
    WHERE s.snapshot_key='snap-early' AND v.variable_key='dart_fitted_tide' AND r.logical_record_key LIKE 'row-20110301T0000'$$, '23514');
SELECT test.raises('a retrospective feature cannot join a causal snapshot',
  $$INSERT INTO ml.snapshot_features(snapshot_id, feature_id)
    SELECT s.snapshot_id, f.feature_id FROM ml.feature_snapshots s, ml.feature_definitions f WHERE s.snapshot_key='snap-early' AND f.feature_key='retro-tide'$$, '23514');
INSERT INTO ml.snapshot_features(snapshot_id, feature_id)
SELECT s.snapshot_id, f.feature_id FROM ml.feature_snapshots s, ml.feature_definitions f WHERE s.snapshot_key='snap-early' AND f.feature_key='wch_last_value';
INSERT INTO ml.snapshot_inputs(snapshot_id, value_id)
SELECT s.snapshot_id, v.value_id FROM ml.feature_snapshots s, core.record_values v JOIN core.records r USING (record_id)
WHERE s.snapshot_key='snap-early' AND v.variable_key='water_column_height' AND r.observed_end <= '2011-03-01T00:30:00Z';

SELECT test.raises('sealing with a wrong input count is refused',
  $$UPDATE ml.feature_snapshots SET input_count = 99, input_set_sha256 = repeat('1',64) WHERE snapshot_key='snap-early'$$, '23514');
UPDATE ml.feature_snapshots SET input_count = 3, input_set_sha256 = repeat('1',64) WHERE snapshot_key='snap-early';
SELECT test.ok('snapshot sealed with a server-assigned seal time', (SELECT sealed_at = '2026-10-14T06:00:00Z' FROM ml.feature_snapshots WHERE snapshot_key='snap-early'));
SELECT test.raises('P01 a sealed snapshot cannot be altered', $$UPDATE ml.feature_snapshots SET mapping_version = 'tampered'$$, '23000');
SELECT test.raises('P01 a sealed snapshot takes no more inputs',
  $$INSERT INTO ml.snapshot_inputs(snapshot_id, value_id) SELECT s.snapshot_id, min(v.value_id) FROM ml.feature_snapshots s, core.record_values v GROUP BY s.snapshot_id$$, '23000');

-- Rows added to the archive LATER do not change the sealed snapshot (the series view may; the snapshot is the stable object).
INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, entity_id, 'row-late-backfill', 'v1', 'measurement', 'archive', '2011-03-01T00:20:00Z', '2011-03-01T00:20:00Z', 'exact', '{}', repeat('9',64), 'n1'
FROM core.records WHERE logical_record_key LIKE 'row-20110301T0000';
SELECT test.eq('P01 sealed snapshot input count is unchanged after the archive grows',
  (SELECT count(*)::int FROM ml.snapshot_inputs i JOIN ml.feature_snapshots s USING (snapshot_id) WHERE s.snapshot_key = 'snap-early'), 3);

-- ---------------------------------------------------------------------------------------------
-- Targets and labels (P03, P04)
-- ---------------------------------------------------------------------------------------------
SELECT test.raises('a measurement forecast must name its variable and horizon',
  $$INSERT INTO ml.target_definitions(target_key, kind, loss_family, label_requirement) VALUES ('t1','measurement_forecast','huber','x')$$, '23514');
SELECT test.raises('binary cross-entropy is not allowed for a measurement forecast',
  $$INSERT INTO ml.target_definitions(target_key, kind, variable_key, unit_key, horizon_seconds, loss_family, label_requirement)
    VALUES ('t2','measurement_forecast','water_column_height','m',900,'binary_cross_entropy','x')$$, '23514');
SELECT test.raises('endpoint consistency needs a tolerance',
  $$INSERT INTO ml.target_definitions(target_key, kind, horizon_seconds, loss_family, label_requirement) VALUES ('t3','endpoint_consistency',900,'binary_cross_entropy','x')$$, '23514');

SELECT test.raises('P04 a missing target is not a label',
  $$INSERT INTO ml.labels(target_id, entity_id, target_time, label_origin, source_value_id, knowledge_basis, label_known_at)
    SELECT t.target_id, e.entity_id, '2011-03-01T00:15:00Z', 'observed_measurement', (SELECT min(value_id) FROM core.record_values), 'observation_time', '2011-03-01T00:15:00Z'
    FROM ml.target_definitions t, core.entities e WHERE t.target_key='dart_wch_forecast_h900' AND e.entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('an observed label must point at a stored observation',
  $$INSERT INTO ml.labels(target_id, entity_id, target_time, value_num, label_origin, knowledge_basis, label_known_at)
    SELECT t.target_id, e.entity_id, '2011-03-01T00:15:00Z', 5800.9, 'observed_measurement', 'observation_time', '2011-03-01T00:15:00Z'
    FROM ml.target_definitions t, core.entities e WHERE t.target_key='dart_wch_forecast_h900' AND e.entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a label cannot be known before its target time',
  $$INSERT INTO ml.labels(target_id, entity_id, target_time, value_num, label_origin, source_value_id, knowledge_basis, label_known_at)
    SELECT t.target_id, e.entity_id, '2011-03-01T00:15:00Z', 5800.9, 'observed_measurement', (SELECT min(value_id) FROM core.record_values), 'observation_time', '2011-03-01T00:00:00Z'
    FROM ml.target_definitions t, core.entities e WHERE t.target_key='dart_wch_forecast_h900' AND e.entity_key='dart-station-21418'$$, '23514');
INSERT INTO ml.labels(target_id, entity_id, target_time, value_num, label_origin, source_value_id, knowledge_basis, label_known_at)
SELECT t.target_id, e.entity_id, r.observed_end, v.value_num, 'observed_measurement', v.value_id, 'observation_time', r.observed_end
FROM ml.target_definitions t, core.entities e, core.record_values v JOIN core.records r USING (record_id)
WHERE t.target_key='dart_wch_forecast_h900' AND e.entity_key='dart-station-21418' AND v.variable_key='water_column_height' AND r.data_mode='archive';
SELECT test.eq('P03 labels eligible to fit at a 00:30 cutoff exclude later-known ones',
  (SELECT count(*)::int FROM ml.labels_for_fit((SELECT target_id FROM ml.target_definitions WHERE target_key='dart_wch_forecast_h900'), '2011-03-01T00:30:00Z', 'observation_time')), 3);
SELECT test.eq('P03 the event-day label only becomes eligible once the cutoff passes it',
  (SELECT count(*)::int FROM ml.labels_for_fit((SELECT target_id FROM ml.target_definitions WHERE target_key='dart_wch_forecast_h900'), '2011-03-12T00:00:00Z', 'observation_time')), 5);

-- ---------------------------------------------------------------------------------------------
-- Model runs (P05, P06) and metrics
-- ---------------------------------------------------------------------------------------------
CREATE TEMP TABLE m AS SELECT (SELECT target_id FROM ml.target_definitions WHERE target_key='dart_wch_forecast_h900') AS tgt,
                              (SELECT snapshot_id FROM ml.feature_snapshots WHERE snapshot_key='snap-early') AS snap;
SELECT test.raises('P05 training targets (train end + horizon) must not reach into validation',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status, training_cutoff, split_train_end, split_val_start, max_target_horizon_seconds, finished_at)
    SELECT 'leaky', 'persistence', 'p1', tgt, snap, 'retrospective_causal', 'observation_time', 'succeeded', '2011-03-08T00:00:00Z', '2011-03-08T00:00:00Z', '2011-03-08T00:10:00Z', 1800, now() FROM m$$, '23514');
SELECT test.raises('P05 validation targets must not reach into the test window either',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status, training_cutoff, split_val_end, split_test_start, max_target_horizon_seconds, finished_at)
    SELECT 'leaky2', 'persistence', 'p1', tgt, snap, 'retrospective_causal', 'observation_time', 'succeeded', '2011-03-08T00:00:00Z', '2011-03-10T23:59:00Z', '2011-03-11T00:00:00Z', 900, now() FROM m$$, '23514');
SELECT test.raises('a run that never finished cannot be recorded as succeeded',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status, training_cutoff)
    SELECT 'unfinished', 'persistence', 'p1', tgt, snap, 'retrospective_causal', 'observation_time', 'succeeded', '2011-03-08T00:00:00Z' FROM m$$, '23514');
SELECT test.raises('a failed run must state why',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, run_mode, knowledge_basis, status) SELECT 'f', 'gru_d', 'g1', tgt, 'retrospective_causal', 'observation_time', 'failed' FROM m$$, '23514');
SELECT test.raises('an artefact needs a checksum',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, run_mode, knowledge_basis, status, artefact_uri) SELECT 'a', 'gru_d', 'g1', tgt, 'retrospective_causal', 'observation_time', 'not_run', 's3://registry/x' FROM m$$, '23514');
SELECT test.raises('a mode/basis mismatch between run and snapshot is refused',
  $$INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status) SELECT 'mm', 'persistence', 'p1', tgt, snap, 'experimental', 'observation_time', 'not_run' FROM m$$, '23514');

-- Honest negative result: persistence baseline succeeds, the candidate is WORSE, and that is stored as-is.
INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status, seed, training_cutoff,
                          split_train_end, split_val_start, split_val_end, split_test_start, max_target_horizon_seconds, finished_at, code_version)
SELECT 'persistence-h900', 'persistence', 'p1', tgt, snap, 'retrospective_causal', 'observation_time', 'succeeded', 0, '2011-03-08T00:00:00Z',
       '2011-03-08T00:00:00Z', '2011-03-09T00:00:00Z', '2011-03-10T23:00:00Z', '2011-03-11T00:00:00Z', 900, now(), 'test'
FROM m;
INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, snapshot_id, run_mode, knowledge_basis, status, seed, training_cutoff, finished_at, baseline_run_id)
SELECT 'candidate-h900', 'lag_regression', 'c1', tgt, snap, 'retrospective_causal', 'observation_time', 'succeeded', 1, '2011-03-08T00:00:00Z', now(),
       (SELECT run_id FROM ml.model_runs WHERE run_key = 'persistence-h900')
FROM m;
INSERT INTO ml.model_metrics(run_id, metric_key, horizon_seconds, split, regime, value, n, baseline_run_id)
SELECT run_id, 'skill_vs_persistence', 900, 'test', 'event', -0.37, 120, baseline_run_id FROM ml.model_runs WHERE run_key = 'candidate-h900';
SELECT test.eq('P06 negative skill versus persistence is stored, not hidden',
  (SELECT value FROM ml.model_metrics WHERE metric_key = 'skill_vs_persistence'), -0.37::double precision);
INSERT INTO ml.model_runs(run_key, model_family, model_version, target_id, run_mode, knowledge_basis, status, failure_reason)
SELECT 'gru-unavailable', 'gru_d', 'g1', tgt, 'retrospective_causal', 'observation_time', 'unavailable', 'artefact missing from trusted registry' FROM m;
SELECT test.raises('P06 an unavailable model cannot have metrics',
  $$INSERT INTO ml.model_metrics(run_id, metric_key, split, value, n) SELECT run_id, 'mae', 'test', 0.1, 10 FROM ml.model_runs WHERE run_key='gru-unavailable'$$, '23514');
SELECT test.raises('metrics must be finite',
  $$INSERT INTO ml.model_metrics(run_id, metric_key, split, value, n) SELECT run_id, 'mae', 'test', 'NaN', 10 FROM ml.model_runs WHERE run_key='persistence-h900'$$, '23514');
SELECT test.raises('model runs are history: no UPDATE', $$UPDATE ml.model_runs SET status = 'failed'$$, '23000');

-- ---------------------------------------------------------------------------------------------
-- Predictions: the stored contract (no fabricated values; generation time != forecast origin)
-- ---------------------------------------------------------------------------------------------
INSERT INTO ml.predictions(entity_id, variable_key, unit_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, generated_at)
SELECT entity_id, 'water_column_height', 'm', 'retrospective_causal', 'observation_time',
       '2011-03-11T06:00:00Z', '2011-03-11T06:00:00Z', '2011-03-11T06:15:00Z', 900, 'not_run', '1999-01-01T00:00:00Z'   -- forged generated_at
FROM core.entities WHERE entity_key = 'dart-station-21418';
SELECT test.eq('contract example stores no forecast value before a model runs',
  (SELECT point_prediction IS NULL AND lower_bound IS NULL AND value_origin = 'model_prediction' FROM ml.predictions), true);
SELECT test.eq('generated_at is the real generation time (2026), not the 2011 origin and not client-supplied',
  (SELECT generated_at FROM ml.predictions), '2026-10-14T06:00:00Z'::timestamptz);
SELECT test.raises('a not_run prediction cannot carry a number',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, point_prediction)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'not_run', 5.0 FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a successful prediction must have a value',
  $$INSERT INTO ml.predictions(run_id, entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status)
    SELECT r.run_id, e.entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'succeeded'
    FROM ml.model_runs r, core.entities e WHERE r.run_key='persistence-h900' AND e.entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a successful prediction needs a run',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, point_prediction)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'succeeded', 5.0 FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('target time must equal origin + horizon',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T08:00:00Z', 900, 'not_run' FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('inputs may not be newer than the forecast origin',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:30:00Z', '2011-03-11T07:15:00Z', 900, 'not_run' FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('an interval needs its level and must bracket the point',
  $$INSERT INTO ml.predictions(run_id, entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, point_prediction, lower_bound, upper_bound)
    SELECT r.run_id, e.entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-01T00:30:00Z', '2011-03-01T00:30:00Z', '2011-03-01T00:45:00Z', 900, 'succeeded', 5.0, 4.0, 6.0
    FROM ml.model_runs r, core.entities e WHERE r.run_key='persistence-h900' AND e.entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a forecast cannot be labelled calibrated without having succeeded',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, calibration_status)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'not_run', 'calibrated' FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a prediction can never claim to be an observation',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, value_origin)
    SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'not_run', 'observed' FROM core.entities WHERE entity_key='dart-station-21418'$$, '23514');
SELECT test.raises('a prediction input cutoff cannot exceed its snapshot cutoff',
  $$INSERT INTO ml.predictions(run_id, entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, point_prediction)
    SELECT r.run_id, e.entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-11T07:00:00Z', '2011-03-11T07:00:00Z', '2011-03-11T07:15:00Z', 900, 'succeeded', 5.0
    FROM ml.model_runs r, core.entities e WHERE r.run_key='persistence-h900' AND e.entity_key='dart-station-21418'$$, '23514');
INSERT INTO ml.predictions(run_id, entity_id, variable_key, unit_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status, point_prediction, lower_bound, upper_bound, interval_level)
SELECT r.run_id, e.entity_id, 'water_column_height', 'm', 'retrospective_causal', 'observation_time', '2011-03-01T00:30:00Z', '2011-03-01T00:30:00Z', '2011-03-01T00:45:00Z', 900, 'succeeded', 5800.1, 5799.9, 5800.3, 0.8
FROM ml.model_runs r, core.entities e WHERE r.run_key='persistence-h900' AND e.entity_key='dart-station-21418';
SELECT test.eq('a legitimate successful forecast is stored with its calibration status defaulting to not_evaluated',
  (SELECT calibration_status FROM ml.predictions WHERE model_status = 'succeeded'), 'not_evaluated');
SELECT test.raises('predictions are append-only', $$UPDATE ml.predictions SET point_prediction = 0$$, '23000');

-- Bridge: a prediction may support an assessment but never become evidence.
INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
SELECT entity_id, 'water_column_height', 'retrospective_causal', 'observation_time', '2011-03-01T00:30:00Z', '2011-03-01T00:30:00Z', 'rules-v1', repeat('7',64)
FROM core.entities WHERE entity_key = 'dart-station-21418';
INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
SELECT entity_id, 'water_column_height', 'experimental', 'observation_time', '2011-03-01T00:30:00Z', '2011-03-01T00:30:00Z', 'rules-v1', repeat('8',64)
FROM core.entities WHERE entity_key = 'dart-station-21418';
SELECT test.raises('a prediction from another mode cannot support the assessment',
  $$INSERT INTO analysis.assessment_predictions(assessment_id, prediction_id)
    SELECT a.assessment_id, p.prediction_id FROM analysis.assessment_versions a, ml.predictions p WHERE a.run_mode='experimental' AND p.model_status='succeeded'$$, '23514');
SELECT test.raises('a not_run prediction cannot support an assessment',
  $$INSERT INTO analysis.assessment_predictions(assessment_id, prediction_id)
    SELECT a.assessment_id, p.prediction_id FROM analysis.assessment_versions a, ml.predictions p WHERE a.run_mode='retrospective_causal' AND p.model_status='not_run'$$, '23514');
INSERT INTO analysis.assessment_predictions(assessment_id, prediction_id, role)
SELECT a.assessment_id, p.prediction_id, 'reconfirmation_flag' FROM analysis.assessment_versions a, ml.predictions p WHERE a.run_mode='retrospective_causal' AND p.model_status='succeeded';
SELECT test.eq('a matching successful prediction can be attached as a reconfirmation flag',
  (SELECT role FROM analysis.assessment_predictions), 'reconfirmation_flag');
SELECT test.eq('and no observation/claim was created by any model output',
  (SELECT count(*)::int FROM analysis.claims), 0);

ROLLBACK;
