-- module: ml
-- requires: base, catalog, raw, records
--
-- Everything a statistical or learned model needs, independent of the trust module:
--   target definitions   - what is being predicted (targets are NOT interchangeable)
--   feature definitions  - variable, unit, transformation, causal policy, version
--   feature snapshots    - sealed, checksummed, time-safe input sets (tensors live in files)
--   labels               - ground truth with the time it became KNOWN
--   model runs / metrics - reproducible training + evaluation, incl. failures and negative skill
--   predictions          - model output, always separate from observations
-- Model output NEVER enters core.records / analysis.claims and is never used as an observed label.

CREATE TABLE ml.target_definitions (
  target_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  target_key       ops.key_text NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  kind             text NOT NULL CHECK (kind IN
    ('measurement_forecast','claim_consistency_current','endpoint_consistency','persistence_until_change','source_reliability','damage_outcome')),
  variable_key     text REFERENCES ref.variables,
  unit_key         text REFERENCES ref.units,
  horizon_seconds  integer CHECK (horizon_seconds > 0),
  tolerance        double precision CHECK (tolerance > 0),
  loss_family      text NOT NULL CHECK (loss_family IN ('squared','absolute','huber','quantile','binary_cross_entropy','other')),
  label_requirement text NOT NULL,            -- what ground truth is required; say so before training
  description      text,
  UNIQUE (target_key, version),
  CHECK (kind <> 'measurement_forecast' OR (variable_key IS NOT NULL AND horizon_seconds IS NOT NULL)),
  CHECK (kind <> 'endpoint_consistency' OR (tolerance IS NOT NULL AND horizon_seconds IS NOT NULL)),
  CHECK (loss_family <> 'binary_cross_entropy' OR kind IN ('claim_consistency_current','endpoint_consistency','persistence_until_change','source_reliability','damage_outcome'))
);
COMMENT ON TABLE ml.target_definitions IS
  'A measurement forecast, claim consistency, endpoint consistency, persistence, source reliability and damage outcome are different targets with different labels.';
CALL ops.make_append_only('ml.target_definitions');

CREATE TABLE ml.feature_definitions (
  feature_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feature_key       ops.key_text NOT NULL,
  version           integer NOT NULL DEFAULT 1,
  variable_key      text NOT NULL REFERENCES ref.variables,
  depends_on_variables text[] NOT NULL DEFAULT '{}',        -- every variable the transformation reads
  unit_key          text REFERENCES ref.units,
  transformation    jsonb NOT NULL,                          -- e.g. {"op":"diff","lag_steps":1}
  causal_policy     text NOT NULL CHECK (causal_policy IN ('causal','retrospective')),
  resample_rule     text,
  lookback_seconds  integer CHECK (lookback_seconds > 0),
  missingness_policy text NOT NULL DEFAULT 'mask_and_age'
    CHECK (missingness_policy IN ('mask_and_age','drop','impute_past_only')),
  description       text,
  UNIQUE (feature_key, version)
);
-- P02: a causal feature may not read a variable whose values were derived using future data.
CREATE FUNCTION ml.feature_definitions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bad text;
BEGIN
  IF NEW.causal_policy = 'causal' THEN
    SELECT string_agg(v.variable_key, ', ') INTO bad
    FROM ref.variables v
    WHERE v.variable_key = ANY (NEW.depends_on_variables || NEW.variable_key)
      AND v.causal_policy <> 'causal_ok';
    IF bad IS NOT NULL THEN
      RAISE EXCEPTION 'causal feature cannot read non-causal variable(s): %', bad USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_feature_definitions_before_insert BEFORE INSERT ON ml.feature_definitions FOR EACH ROW EXECUTE FUNCTION ml.feature_definitions_before_insert();
CALL ops.make_append_only('ml.feature_definitions');

CREATE TABLE ml.feature_snapshots (
  snapshot_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  snapshot_key     ops.key_text NOT NULL UNIQUE,
  run_mode         text NOT NULL,
  knowledge_basis  text NOT NULL,
  causal_only      boolean NOT NULL DEFAULT true,           -- true: only variables with causal_policy='causal_ok' may enter
  input_cutoff     timestamptz NOT NULL,
  mapping_version  text NOT NULL,
  bin_rule         text,
  axes             jsonb NOT NULL DEFAULT '{}',              -- e.g. {"X":["time_bin","entity","feature"],"M":[...],"A":[...],"Q":[...]}
  index_maps       jsonb NOT NULL DEFAULT '{}',              -- entity / variable / source index maps; row 100 here is not row 100 elsewhere
  file_uri         text,                                     -- tensor/parquet file outside the DB
  file_sha256      ops.sha256_hex,
  input_set_sha256 ops.sha256_hex,
  input_count      integer,
  created_at       timestamptz NOT NULL DEFAULT ops.server_now(),
  sealed_at        timestamptz,
  FOREIGN KEY (run_mode, knowledge_basis) REFERENCES ref.mode_bases (mode_key, knowledge_basis),
  CHECK ((sealed_at IS NULL) = (input_set_sha256 IS NULL AND input_count IS NULL))
);
COMMENT ON TABLE ml.feature_snapshots IS
  'Immutable once sealed. Later-added archive rows cannot change a sealed snapshot (P01); inputs are VALUES, so a record containing both a raw and a future-fitted field contributes only the eligible one.';

CREATE TABLE ml.snapshot_features (
  snapshot_id bigint NOT NULL REFERENCES ml.feature_snapshots,
  feature_id  bigint NOT NULL REFERENCES ml.feature_definitions,
  PRIMARY KEY (snapshot_id, feature_id)
);
CREATE FUNCTION ml.snapshot_features_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s ml.feature_snapshots; f ml.feature_definitions;
BEGIN
  SELECT * INTO s FROM ml.feature_snapshots WHERE snapshot_id = NEW.snapshot_id;
  SELECT * INTO f FROM ml.feature_definitions WHERE feature_id = NEW.feature_id;
  IF s.sealed_at IS NOT NULL THEN RAISE EXCEPTION 'snapshot is sealed' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF s.causal_only AND f.causal_policy <> 'causal' THEN
    RAISE EXCEPTION 'retrospective feature % cannot join a causal snapshot', f.feature_key USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_snapshot_features_before_insert BEFORE INSERT ON ml.snapshot_features FOR EACH ROW EXECUTE FUNCTION ml.snapshot_features_before_insert();
CALL ops.make_append_only('ml.snapshot_features');

CREATE TABLE ml.snapshot_inputs (
  snapshot_id bigint NOT NULL REFERENCES ml.feature_snapshots,
  value_id    bigint NOT NULL REFERENCES core.record_values,
  PRIMARY KEY (snapshot_id, value_id)
);
-- P01/P02 at the door: a value enters only if (a) known by the snapshot cutoff under its basis,
-- (b) its mode may read that data, (c) causal snapshots take causal variables only.
CREATE FUNCTION ml.snapshot_inputs_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s ml.feature_snapshots; r core.records; v core.record_values; cp text; k timestamptz;
BEGIN
  SELECT * INTO s FROM ml.feature_snapshots WHERE snapshot_id = NEW.snapshot_id;
  IF s.sealed_at IS NOT NULL THEN
    RAISE EXCEPTION 'snapshot is sealed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT * INTO v FROM core.record_values WHERE value_id = NEW.value_id;
  SELECT * INTO r FROM core.records WHERE record_id = v.record_id;
  IF NOT EXISTS (SELECT 1 FROM ref.mode_data WHERE mode_key = s.run_mode AND data_mode = r.data_mode) THEN
    RAISE EXCEPTION 'mode % may not read % data', s.run_mode, r.data_mode USING ERRCODE = 'check_violation';
  END IF;
  SELECT knowledge_at INTO k FROM core.record_knowledge WHERE record_id = r.record_id AND knowledge_basis = s.knowledge_basis;
  IF k IS NULL OR k > s.input_cutoff THEN
    RAISE EXCEPTION 'value not known by the snapshot cutoff (%), basis %', s.input_cutoff, s.knowledge_basis USING ERRCODE = 'check_violation';
  END IF;
  SELECT causal_policy INTO cp FROM ref.variables WHERE variable_key = v.variable_key;
  IF s.causal_only AND cp <> 'causal_ok' THEN
    RAISE EXCEPTION 'variable % (%) is not allowed in a causal snapshot', v.variable_key, cp USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_snapshot_inputs_before_insert BEFORE INSERT ON ml.snapshot_inputs FOR EACH ROW EXECUTE FUNCTION ml.snapshot_inputs_before_insert();
CALL ops.make_append_only('ml.snapshot_inputs');

-- Seal exactly once, with the real count; afterwards the snapshot row never changes.
CREATE FUNCTION ml.snapshots_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  IF OLD.sealed_at IS NOT NULL THEN
    RAISE EXCEPTION 'sealed snapshots are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF to_jsonb(NEW) - ARRAY['sealed_at','input_set_sha256','input_count','file_uri','file_sha256']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['sealed_at','input_set_sha256','input_count','file_uri','file_sha256'] THEN
    RAISE EXCEPTION 'only sealing fields may change' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT count(*) INTO n FROM ml.snapshot_inputs WHERE snapshot_id = OLD.snapshot_id;
  IF n = 0 OR NEW.input_count IS DISTINCT FROM n::int THEN
    RAISE EXCEPTION 'sealing needs input_count to equal the % stored inputs (and at least one)', n USING ERRCODE = 'check_violation';
  END IF;
  NEW.sealed_at := ops.server_now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_snapshots_update BEFORE UPDATE ON ml.feature_snapshots FOR EACH ROW EXECUTE FUNCTION ml.snapshots_guard_update();
CREATE TRIGGER trg_snapshots_delete BEFORE DELETE ON ml.feature_snapshots FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

-- Labels: ground truth + the time it became known. Predictions can never be labels (source_value_id points at observations).
CREATE TABLE ml.labels (
  label_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  target_id       bigint NOT NULL REFERENCES ml.target_definitions,
  entity_id       bigint NOT NULL REFERENCES core.entities,
  target_time     timestamptz NOT NULL,
  value_num       double precision,
  value_text      text,
  lower_bound     double precision,
  upper_bound     double precision,
  label_origin    text NOT NULL CHECK (label_origin IN ('observed_measurement','adjudicated','reviewed_task','derived_rule')),
  source_value_id bigint REFERENCES core.record_values,
  knowledge_basis text NOT NULL REFERENCES ref.knowledge_bases,
  label_known_at  timestamptz NOT NULL,
  adjudication_note text,
  created_at      timestamptz NOT NULL DEFAULT ops.server_now(),
  UNIQUE (target_id, entity_id, target_time, knowledge_basis),
  -- A missing target is not a label: no value, no row.
  CHECK (value_num IS NOT NULL OR value_text IS NOT NULL OR (lower_bound IS NOT NULL AND upper_bound IS NOT NULL)),
  CHECK (value_num IS NULL OR value_num NOT IN ('NaN'::double precision,'Infinity'::double precision,'-Infinity'::double precision)),
  CHECK (label_origin <> 'observed_measurement' OR source_value_id IS NOT NULL),
  CHECK (label_origin NOT IN ('adjudicated','reviewed_task') OR adjudication_note IS NOT NULL),
  CHECK (label_known_at >= target_time),
  CHECK (lower_bound IS NULL OR upper_bound IS NULL OR lower_bound <= upper_bound)
);
COMMENT ON COLUMN ml.labels.label_known_at IS
  'Time the label became known UNDER knowledge_basis (observation_time basis: the observation time itself; local_receipt: when we received it). Fit queries filter on this, never on target_time alone (P03).';
CALL ops.make_append_only('ml.labels');

CREATE TABLE ml.model_runs (
  run_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_key          ops.key_text NOT NULL UNIQUE,
  model_family     text NOT NULL,                            -- persistence | local_trend | lag_regression | gru_d ...
  model_version    text NOT NULL,
  target_id        bigint NOT NULL REFERENCES ml.target_definitions,
  snapshot_id      bigint REFERENCES ml.feature_snapshots,
  run_mode         text NOT NULL,
  knowledge_basis  text NOT NULL,
  status           text NOT NULL DEFAULT 'not_run'
    CHECK (status IN ('not_run','running','succeeded','failed','abstained','unavailable')),
  seed             integer,
  training_cutoff  timestamptz,                              -- no fit data observed/known after this
  calibration_cutoff timestamptz,
  label_known_cutoff timestamptz,                            -- labels used must have label_known_at <= this
  split_train_end  timestamptz,
  split_val_start  timestamptz,
  split_val_end    timestamptz,
  split_test_start timestamptz,
  max_target_horizon_seconds integer CHECK (max_target_horizon_seconds > 0),
  hyperparameters  jsonb NOT NULL DEFAULT '{}',
  fit_dependencies jsonb NOT NULL DEFAULT '{}',              -- e.g. {"tide_fit_cutoff":"2011-03-08T00:00:00Z"}
  code_version     text,
  artefact_uri     text,
  artefact_sha256  ops.sha256_hex,
  baseline_run_id  bigint REFERENCES ml.model_runs,
  created_at       timestamptz NOT NULL DEFAULT ops.server_now(),
  started_at       timestamptz,
  finished_at      timestamptz,
  failure_reason   text CHECK (length(failure_reason) <= 1000),
  FOREIGN KEY (run_mode, knowledge_basis) REFERENCES ref.mode_bases (mode_key, knowledge_basis),
  CHECK (artefact_uri IS NULL OR artefact_sha256 IS NOT NULL),
  CHECK (status NOT IN ('running','succeeded','abstained') OR (snapshot_id IS NOT NULL AND training_cutoff IS NOT NULL)),
  CHECK (status <> 'succeeded' OR finished_at IS NOT NULL),
  CHECK (status NOT IN ('failed','unavailable') OR failure_reason IS NOT NULL),
  -- P05: the last training TARGET (train end + horizon) must not reach into validation, nor validation into test.
  CHECK (split_train_end IS NULL OR split_val_start IS NULL OR max_target_horizon_seconds IS NULL
         OR split_train_end + make_interval(secs => max_target_horizon_seconds) <= split_val_start),
  CHECK (split_val_end IS NULL OR split_test_start IS NULL OR max_target_horizon_seconds IS NULL
         OR split_val_end + make_interval(secs => max_target_horizon_seconds) <= split_test_start),
  CHECK (split_train_end IS NULL OR training_cutoff IS NULL OR split_train_end <= training_cutoff)
);
COMMENT ON COLUMN ml.model_runs.status IS 'Values/metrics stay absent until a model actually runs; failed/unavailable models leave deterministic assessment untouched.';
COMMENT ON COLUMN ml.model_runs.artefact_uri IS 'Only artefacts from the trusted model registry; arbitrary uploaded pickles are never loaded.';

CREATE FUNCTION ml.model_runs_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s ml.feature_snapshots;
BEGIN
  NEW.created_at := ops.server_now();
  IF NEW.snapshot_id IS NOT NULL THEN
    SELECT * INTO s FROM ml.feature_snapshots WHERE snapshot_id = NEW.snapshot_id;
    IF NEW.status IN ('running','succeeded','abstained') AND s.sealed_at IS NULL THEN
      RAISE EXCEPTION 'a run needs a sealed snapshot' USING ERRCODE = 'check_violation';
    END IF;
    IF (s.run_mode, s.knowledge_basis) IS DISTINCT FROM (NEW.run_mode, NEW.knowledge_basis) THEN
      RAISE EXCEPTION 'run mode/basis must match its snapshot' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_model_runs_before_insert BEFORE INSERT ON ml.model_runs FOR EACH ROW EXECUTE FUNCTION ml.model_runs_before_insert();
CALL ops.make_append_only('ml.model_runs');       -- a re-run is a new run row, so history and failures stay visible

CREATE TABLE ml.model_metrics (
  metric_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id           bigint NOT NULL REFERENCES ml.model_runs,
  metric_key       text NOT NULL CHECK (metric_key IN
    ('mae','rmse','skill_vs_persistence','interval_coverage','interval_width','abstention_rate','pinball_loss','brier','log_loss','n_origins')),
  horizon_seconds  integer NOT NULL DEFAULT 0,               -- 0 = not horizon-specific
  split            text NOT NULL CHECK (split IN ('train','val','test')),
  regime           text NOT NULL DEFAULT 'all',              -- all | quiet | event ...
  value            double precision NOT NULL CHECK (value NOT IN ('NaN'::double precision,'Infinity'::double precision,'-Infinity'::double precision)),
  n                integer NOT NULL CHECK (n >= 0),
  baseline_run_id  bigint REFERENCES ml.model_runs,
  note             text,
  UNIQUE (run_id, metric_key, horizon_seconds, split, regime)
);
-- Metrics exist only for a run that actually ran. skill_vs_persistence may be negative: that is a valid result.
CREATE FUNCTION ml.model_metrics_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM ml.model_runs WHERE run_id = NEW.run_id;
  IF st <> 'succeeded' THEN
    RAISE EXCEPTION 'metrics can only be recorded for a succeeded run (status %)', st USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_model_metrics_before_insert BEFORE INSERT ON ml.model_metrics FOR EACH ROW EXECUTE FUNCTION ml.model_metrics_before_insert();
CALL ops.make_append_only('ml.model_metrics');

-- The forecast contract: actual generation time is separate from the (possibly historical) forecast origin.
CREATE TABLE ml.predictions (
  prediction_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id           bigint REFERENCES ml.model_runs,
  entity_id        bigint NOT NULL REFERENCES core.entities,
  incident_id      bigint REFERENCES core.incidents,
  variable_key     text NOT NULL REFERENCES ref.variables,
  unit_key         text REFERENCES ref.units,
  snapshot_id      bigint REFERENCES ml.feature_snapshots,
  run_mode         text NOT NULL,
  knowledge_basis  text NOT NULL,
  forecast_origin_at timestamptz NOT NULL,                   -- the reference time the forecast is made FROM (may be historical)
  input_cutoff     timestamptz NOT NULL,
  target_at        timestamptz NOT NULL,
  horizon_seconds  integer NOT NULL CHECK (horizon_seconds > 0),
  generated_at     timestamptz NOT NULL DEFAULT ops.server_now(),   -- when the model actually ran
  model_status     text NOT NULL CHECK (model_status IN ('not_run','succeeded','failed','abstained')),
  point_prediction double precision,
  lower_bound      double precision,
  upper_bound      double precision,
  interval_level   double precision CHECK (interval_level > 0 AND interval_level < 1),
  calibration_status text NOT NULL DEFAULT 'not_evaluated' CHECK (calibration_status IN ('not_evaluated','uncalibrated','calibrated')),
  value_origin     text NOT NULL DEFAULT 'model_prediction' CHECK (value_origin = 'model_prediction'),
  FOREIGN KEY (run_mode, knowledge_basis) REFERENCES ref.mode_bases (mode_key, knowledge_basis),
  UNIQUE (run_id, entity_id, variable_key, forecast_origin_at, horizon_seconds),
  CHECK (input_cutoff <= forecast_origin_at),
  CHECK (target_at = forecast_origin_at + make_interval(secs => horizon_seconds)),
  CHECK (run_id IS NOT NULL OR model_status = 'not_run'),
  -- No fabricated forecasts: a value exists only when a model actually succeeded.
  CHECK ((model_status = 'succeeded') = (point_prediction IS NOT NULL)),
  CHECK (model_status = 'succeeded' OR (lower_bound IS NULL AND upper_bound IS NULL AND interval_level IS NULL)),
  CHECK ((lower_bound IS NULL) = (upper_bound IS NULL)),
  CHECK (lower_bound IS NULL OR interval_level IS NOT NULL),
  CHECK (lower_bound IS NULL OR (lower_bound <= point_prediction AND point_prediction <= upper_bound)),
  CHECK (point_prediction IS NULL OR point_prediction NOT IN ('NaN'::double precision,'Infinity'::double precision,'-Infinity'::double precision)),
  CHECK (calibration_status <> 'calibrated' OR model_status = 'succeeded')
);
CREATE INDEX predictions_lookup ON ml.predictions (entity_id, variable_key, forecast_origin_at);

CREATE FUNCTION ml.predictions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r ml.model_runs; s ml.feature_snapshots;
BEGIN
  NEW.generated_at := ops.server_now();
  IF NEW.run_id IS NOT NULL THEN
    SELECT * INTO r FROM ml.model_runs WHERE run_id = NEW.run_id;
    IF (r.run_mode, r.knowledge_basis) IS DISTINCT FROM (NEW.run_mode, NEW.knowledge_basis) THEN
      RAISE EXCEPTION 'prediction mode/basis must equal its run''s' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.model_status = 'succeeded' AND r.status <> 'succeeded' THEN
      RAISE EXCEPTION 'a successful prediction needs a succeeded run (run is %)', r.status USING ERRCODE = 'check_violation';
    END IF;
    NEW.snapshot_id := coalesce(NEW.snapshot_id, r.snapshot_id);
  END IF;
  IF NEW.snapshot_id IS NOT NULL THEN
    SELECT * INTO s FROM ml.feature_snapshots WHERE snapshot_id = NEW.snapshot_id;
    IF NEW.input_cutoff > s.input_cutoff THEN
      RAISE EXCEPTION 'prediction input cutoff is after its snapshot cutoff' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_predictions_before_insert BEFORE INSERT ON ml.predictions FOR EACH ROW EXECUTE FUNCTION ml.predictions_before_insert();
CALL ops.make_append_only('ml.predictions');

-- ---------------------------------------------------------------------------------------------
-- The one door for time-series modelling: values visible at a cutoff, causal by default.
-- Returns the newest normalization of each (record, component); only latest-known record VERSIONS.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION ml.series_as_of(
  p_entity_key text, p_variable text, p_mode text, p_cutoff timestamptz,
  p_basis text DEFAULT NULL, p_from timestamptz DEFAULT NULL, p_causal boolean DEFAULT true)
RETURNS TABLE (value_id bigint, record_id bigint, observed_at timestamptz, knowledge_at timestamptz,
               value_num double precision, unit_key text, quality_code text, quality_flags text[])
LANGUAGE plpgsql STABLE AS $$
DECLARE cp text; kb text;
BEGIN
  SELECT v.causal_policy INTO cp FROM ref.variables v WHERE v.variable_key = p_variable;
  IF cp IS NULL THEN RAISE EXCEPTION 'unknown variable %', p_variable USING ERRCODE = 'foreign_key_violation'; END IF;
  IF p_causal AND cp <> 'causal_ok' THEN
    RAISE EXCEPTION 'variable % is % and cannot enter a causal series; ask with p_causal => false for explicitly retrospective use', p_variable, cp
      USING ERRCODE = 'check_violation';
  END IF;
  kb := coalesce(p_basis, (SELECT min(mb.knowledge_basis) FROM ref.mode_bases mb WHERE mb.mode_key = p_mode));
  RETURN QUERY
    SELECT DISTINCT ON (r.record_id, rv.component)
           rv.value_id, r.record_id, coalesce(r.observed_end, r.observed_start), k.knowledge_at,
           rv.value_num, rv.unit_key, rv.quality_code, rv.quality_flags
    FROM core.current_versions_known_at(p_mode, p_cutoff, p_basis) r
    JOIN core.entities e ON e.entity_id = r.entity_id AND e.entity_key = p_entity_key
    JOIN core.record_values rv ON rv.record_id = r.record_id AND rv.variable_key = p_variable
    JOIN core.record_knowledge k ON k.record_id = r.record_id AND k.knowledge_basis = kb
    WHERE p_from IS NULL OR coalesce(r.observed_end, r.observed_start) >= p_from
    ORDER BY r.record_id, rv.component, rv.value_id DESC;
END $$;

-- P03: labels eligible to FIT a model at a cutoff - already KNOWN (under the basis) and not about the future.
-- Training code uses this instead of filtering on target_time alone.
CREATE FUNCTION ml.labels_for_fit(p_target_id bigint, p_fit_cutoff timestamptz, p_basis text)
RETURNS SETOF ml.labels LANGUAGE sql STABLE AS $$
  SELECT * FROM ml.labels
  WHERE target_id = p_target_id AND knowledge_basis = p_basis
    AND label_known_at <= p_fit_cutoff AND target_time <= p_fit_cutoff
$$;
