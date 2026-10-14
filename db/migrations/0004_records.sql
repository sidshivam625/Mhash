-- module: records
-- requires: base, catalog, raw
--
-- The canonical store: data assets (files), immutable versioned records, typed values, links,
-- and the ONE door through which every analysis reads "what was known at time T".
-- Records are append-only. Corrections, revisions and cancellations are NEW versions plus links,
-- never UPDATEs. Model outputs never live here (see ml.predictions).

-- ---------------------------------------------------------------------------------------------
-- Value validation shared by record values and claims
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION ref.check_value(p_variable text, p_num double precision, p_text text, p_unit text)
RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE v ref.variables; u ref.units;
BEGIN
  SELECT * INTO v FROM ref.variables WHERE variable_key = p_variable;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown variable %', p_variable USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF num_nonnulls(p_num, p_text) <> 1 THEN
    RAISE EXCEPTION 'exactly one of value_num / value_text must be set (variable %)', p_variable USING ERRCODE = 'check_violation';
  END IF;
  IF v.value_kind = 'categorical' THEN
    IF p_text IS NULL OR NOT (p_text = ANY (v.allowed_values)) THEN
      RAISE EXCEPTION 'value % is not in the vocabulary of %', p_text, p_variable USING ERRCODE = 'check_violation';
    END IF;
    IF p_unit IS NOT NULL THEN
      RAISE EXCEPTION 'categorical variable % takes no unit', p_variable USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF p_num IS NULL THEN
      RAISE EXCEPTION 'variable % needs a numeric value', p_variable USING ERRCODE = 'check_violation';
    END IF;
    IF p_num IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision) THEN
      RAISE EXCEPTION 'non-finite value for %', p_variable USING ERRCODE = 'check_violation';
    END IF;
    IF v.canonical_unit IS NOT NULL THEN
      IF p_unit IS NULL THEN
        RAISE EXCEPTION 'variable % requires a unit', p_variable USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO u FROM ref.units WHERE unit_key = p_unit;
      IF NOT FOUND OR u.dimension IS DISTINCT FROM v.dimension THEN
        RAISE EXCEPTION 'unit % is not a % unit (variable %)', p_unit, v.dimension, p_variable USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------------------------
-- Data assets: files/series a dataset publishes. An inventory entry is listed_only until bytes exist.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE core.data_assets (
  data_asset_id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_key           ops.key_text NOT NULL UNIQUE,
  dataset_id          bigint NOT NULL REFERENCES core.datasets,
  original_location   text NOT NULL,
  original_format     text,
  original_crs        text,
  availability_status text NOT NULL DEFAULT 'listed_only'
    CHECK (availability_status IN ('listed_only','downloaded','parsed','failed','restricted')),
  raw_object_id       bigint REFERENCES raw.objects,
  sha256              ops.sha256_hex,
  checksum_basis      text CHECK (checksum_basis IN ('team_reported','verified_local')),
  byte_size           bigint CHECK (byte_size >= 0),
  downloaded_at       timestamptz,
  status_note         text,
  created_at          timestamptz NOT NULL DEFAULT ops.server_now(),
  -- Nothing counts as obtained until a stored object with a locally verified checksum exists.
  CHECK (availability_status NOT IN ('downloaded','parsed')
         OR (raw_object_id IS NOT NULL AND sha256 IS NOT NULL AND checksum_basis = 'verified_local' AND downloaded_at IS NOT NULL)),
  CHECK ((sha256 IS NULL) = (checksum_basis IS NULL))
);

-- ---------------------------------------------------------------------------------------------
-- Immutable versioned records
-- ---------------------------------------------------------------------------------------------
CREATE TABLE core.records (
  record_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_id          bigint NOT NULL REFERENCES core.datasets,
  data_asset_id       bigint REFERENCES core.data_assets,
  raw_object_id       bigint REFERENCES raw.objects,
  entity_id           bigint REFERENCES core.entities,            -- primary subject; claims carry per-assertion entities
  logical_record_key  text NOT NULL CHECK (length(logical_record_key) BETWEEN 1 AND 512),
  version_key         text NOT NULL CHECK (length(version_key) BETWEEN 1 AND 512),
  record_kind         text NOT NULL REFERENCES ref.record_kinds,
  data_mode           text NOT NULL REFERENCES ref.data_modes,
  lifecycle_action    text CHECK (lifecycle_action IN ('new','update','correct','cancel')),

  -- Times are NOT interchangeable (see docs/database/time-model.md)
  observed_start      timestamptz,
  observed_end        timestamptz,
  observed_time_quality text NOT NULL CHECK (observed_time_quality IN ('exact','interval','inferred','unknown')),
  issued_at           timestamptz,
  source_updated_at   timestamptz,
  available_at        timestamptz,                                 -- verified availability of THIS version
  available_at_basis  text,
  ingested_at         timestamptz NOT NULL DEFAULT ops.server_now(),  -- overwritten by trigger: client value ignored
  scenario_received_at timestamptz,                                -- synthetic scenarios only
  valid_from          timestamptz,
  valid_to            timestamptz,
  expires_at          timestamptz,                                 -- source information expiry (lifecycle fact, not an all-clear)
  original_time_text  text,
  original_tz         text,
  time_precision      text,

  payload             jsonb NOT NULL,
  content_sha256      ops.sha256_hex NOT NULL,
  quality_flags       text[] NOT NULL DEFAULT '{}',
  normalization_version text NOT NULL,                             -- NOT part of the identity key
  submitted_by        bigint REFERENCES ops.actors,

  UNIQUE (dataset_id, logical_record_key, version_key),
  CHECK (observed_end IS NULL OR observed_start IS NULL OR observed_end >= observed_start),
  CHECK ((observed_time_quality = 'unknown') = (observed_start IS NULL AND observed_end IS NULL)),
  CHECK (observed_time_quality = 'unknown' OR (observed_start IS NOT NULL AND observed_end IS NOT NULL)),
  CHECK ((available_at IS NULL) = (available_at_basis IS NULL)),
  CHECK (available_at IS NULL OR observed_end IS NULL OR available_at >= observed_end),
  CHECK (scenario_received_at IS NULL OR data_mode = 'synthetic'),
  CHECK (scenario_received_at IS NULL OR observed_end IS NULL OR scenario_received_at >= observed_end),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);
COMMENT ON COLUMN core.records.ingested_at IS
  'Actual local receipt, assigned by the server. A 2011 observation imported in 2026 gets a 2026 value - never a back-dated one.';
COMMENT ON COLUMN core.records.version_key IS
  'Source version or stable content identity. Never an import timestamp: re-importing the same version must hit the UNIQUE key.';
CREATE INDEX records_entity_time  ON core.records (entity_id, observed_end);
CREATE INDEX records_ingested     ON core.records (dataset_id, ingested_at);
CREATE INDEX records_available    ON core.records (available_at) WHERE available_at IS NOT NULL;
CREATE INDEX records_scenario     ON core.records (scenario_received_at) WHERE scenario_received_at IS NOT NULL;

CREATE FUNCTION core.records_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d core.datasets; a core.data_assets; skew interval;
BEGIN
  SELECT * INTO d FROM core.datasets WHERE dataset_id = NEW.dataset_id;
  IF NEW.data_mode <> d.data_mode THEN
    RAISE EXCEPTION 'record data_mode % does not match dataset % (%)', NEW.data_mode, d.dataset_key, d.data_mode
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.data_asset_id IS NOT NULL THEN
    SELECT * INTO a FROM core.data_assets WHERE data_asset_id = NEW.data_asset_id;
    IF a.dataset_id <> NEW.dataset_id THEN
      RAISE EXCEPTION 'data asset belongs to another dataset' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  NEW.ingested_at := ops.server_now();                   -- server-owned; whatever the client sent is discarded

  skew := make_interval(secs => (SELECT value::int FROM ops.meta WHERE key = 'max_future_skew_seconds'));
  IF NEW.data_mode = 'live' AND NEW.observed_end IS NOT NULL AND NEW.observed_end > NEW.ingested_at + skew THEN
    RAISE EXCEPTION 'observation time is in the future relative to receipt; quarantine instead (raw.quarantine)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_records_before_insert BEFORE INSERT ON core.records FOR EACH ROW EXECUTE FUNCTION core.records_before_insert();
CALL ops.make_append_only('core.records');

-- Typed values: unit/datum/aggregation travel with every number.
CREATE TABLE core.record_values (
  value_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id         bigint NOT NULL REFERENCES core.records,
  variable_key      text NOT NULL REFERENCES ref.variables,
  component         text NOT NULL DEFAULT '',                    -- distinguishes e.g. sensor channel / depth level
  value_num         double precision,
  value_text        text,
  unit_key          text REFERENCES ref.units,
  reference_datum   text,
  aggregation       text NOT NULL DEFAULT 'instantaneous'
    CHECK (aggregation IN ('instantaneous','interval_total','cumulative_total','interval_mean','interval_max','interval_min')),
  aggregation_seconds integer CHECK (aggregation_seconds > 0),
  quality_code      text,
  quality_flags     text[] NOT NULL DEFAULT '{}',
  original_value_text text,                                      -- as published, before any conversion
  original_unit     text,
  normalization_version text NOT NULL,
  UNIQUE (record_id, variable_key, component, normalization_version),
  CHECK (aggregation IN ('instantaneous','cumulative_total') OR aggregation_seconds IS NOT NULL)
);
CREATE INDEX record_values_var ON core.record_values (variable_key, record_id);

CREATE FUNCTION core.record_values_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ref.check_value(NEW.variable_key, NEW.value_num, NEW.value_text, NEW.unit_key);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_record_values_before_insert BEFORE INSERT ON core.record_values FOR EACH ROW EXECUTE FUNCTION core.record_values_before_insert();
CALL ops.make_append_only('core.record_values');

CREATE TABLE core.record_incidents (
  record_id   bigint NOT NULL REFERENCES core.records,
  incident_id bigint NOT NULL REFERENCES core.incidents,
  method      text NOT NULL DEFAULT 'explicit',
  PRIMARY KEY (record_id, incident_id)
);

-- Record-level links: supersedes / derived_from / duplicate / support / potential_conflict / cancels / corrects.
CREATE TABLE core.record_links (
  link_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_record_id bigint NOT NULL REFERENCES core.records,
  to_record_id   bigint NOT NULL REFERENCES core.records,
  link_type      text NOT NULL CHECK (link_type IN ('supersedes','derived_from','duplicate','supports','potential_conflict','cancels','corrects')),
  method         text NOT NULL,                                 -- e.g. provider_reference | hash_match | reviewer
  evidence       jsonb NOT NULL DEFAULT '{}',
  verified       boolean NOT NULL DEFAULT false,                -- true only when set by trusted server-side processing
  known_from     timestamptz NOT NULL DEFAULT ops.server_now(),
  known_to       timestamptz,
  created_by     bigint REFERENCES ops.actors,
  CHECK (from_record_id <> to_record_id),
  CHECK (known_to IS NULL OR known_to >= known_from),
  UNIQUE (from_record_id, to_record_id, link_type, method)
);
CREATE TRIGGER trg_record_links_stamp BEFORE INSERT ON core.record_links FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('known_from');
-- A link can be retracted (known_to) exactly once; nothing else about it can change.
CREATE FUNCTION core.guard_link_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.known_to IS NOT NULL OR NEW.known_to IS NULL
     OR (to_jsonb(NEW) - 'known_to') IS DISTINCT FROM (to_jsonb(OLD) - 'known_to') THEN
    RAISE EXCEPTION 'record links are immutable except one retraction (known_to)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_record_links_update BEFORE UPDATE ON core.record_links FOR EACH ROW EXECUTE FUNCTION core.guard_link_update();
CREATE TRIGGER trg_record_links_delete BEFORE DELETE ON core.record_links FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

-- ---------------------------------------------------------------------------------------------
-- Knowledge: the single definition of "when did the system know this version?"
-- ---------------------------------------------------------------------------------------------
CREATE VIEW core.record_knowledge AS
  SELECT record_id, 'local_receipt'::text          AS knowledge_basis, ingested_at                          AS knowledge_at FROM core.records
  UNION ALL
  SELECT record_id, 'historical_availability',     available_at          FROM core.records WHERE available_at IS NOT NULL
  UNION ALL
  SELECT record_id, 'observation_time',            observed_end          FROM core.records WHERE observed_end IS NOT NULL
  UNION ALL
  SELECT record_id, 'scenario_clock',              scenario_received_at  FROM core.records WHERE scenario_received_at IS NOT NULL;
COMMENT ON VIEW core.record_knowledge IS
  'One row per (record, basis) where that basis is defined. A record with no available_at is simply never known under historical_availability.';

-- Records visible to a processing mode at a cutoff. Analyses must read through this (or the claim/value
-- equivalents), never straight from core.records, so no future record, version or label can leak in.
CREATE FUNCTION core.records_known_at(p_mode text, p_cutoff timestamptz, p_basis text DEFAULT NULL)
RETURNS SETOF core.records LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.processing_modes WHERE mode_key = p_mode) THEN
    RAISE EXCEPTION 'unknown processing mode %', p_mode USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_mode = 'experimental' AND p_basis IS NULL THEN
    RAISE EXCEPTION 'experimental mode must name its knowledge basis' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_basis IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ref.mode_bases WHERE mode_key = p_mode AND knowledge_basis = p_basis) THEN
    RAISE EXCEPTION 'basis % is not valid for mode %', p_basis, p_mode USING ERRCODE = 'invalid_parameter_value';
  END IF;
  RETURN QUERY
    SELECT r.*
    FROM core.records r
    JOIN core.record_knowledge k ON k.record_id = r.record_id
    JOIN ref.mode_bases mb ON mb.mode_key = p_mode AND mb.knowledge_basis = k.knowledge_basis
                          AND (p_basis IS NULL OR mb.knowledge_basis = p_basis)
    JOIN ref.mode_data md ON md.mode_key = p_mode AND md.data_mode = r.data_mode
    WHERE k.knowledge_at <= p_cutoff;
END $$;

-- Latest KNOWN version of each logical record. A late-arriving older version never replaces a newer one.
CREATE FUNCTION core.current_versions_known_at(p_mode text, p_cutoff timestamptz, p_basis text DEFAULT NULL)
RETURNS SETOF core.records LANGUAGE sql STABLE AS $$
  SELECT r.*
  FROM core.records r
  WHERE r.record_id IN (
    SELECT record_id FROM (
      SELECT k.record_id,
             row_number() OVER (PARTITION BY k.dataset_id, k.logical_record_key
                                ORDER BY coalesce(k.source_updated_at, k.issued_at, k.ingested_at) DESC, k.record_id DESC) AS rn
      FROM core.records_known_at(p_mode, p_cutoff, p_basis) k) s
    WHERE rn = 1)
$$;
