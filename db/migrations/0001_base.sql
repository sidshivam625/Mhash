-- module: base
-- requires:
--
-- Foundation shared by every other module: schemas, server-controlled clock, append-only helper,
-- actors/audit, and the small reference registries (modes, knowledge bases, units, variables ...).
-- Nothing here is hazard- or model-specific; new hazards/models add rows to ref.*, not tables.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE SCHEMA IF NOT EXISTS ops;       -- clock, actors, audit, migration bookkeeping
CREATE SCHEMA IF NOT EXISTS ref;       -- small registries / enumerations (data, not code)
CREATE SCHEMA IF NOT EXISTS raw;       -- original bytes, collection health, quarantine
CREATE SCHEMA IF NOT EXISTS core;      -- catalog + immutable versioned records
CREATE SCHEMA IF NOT EXISTS analysis;  -- claims, graph, assessments, tasks, reviews
CREATE SCHEMA IF NOT EXISTS ml;        -- feature definitions/snapshots, labels, model runs, predictions

COMMENT ON SCHEMA ops      IS 'Operational plumbing: server clock, actors, audit log.';
COMMENT ON SCHEMA ref      IS 'Registries: modes, knowledge bases, units, variables, relation types, reason codes.';
COMMENT ON SCHEMA raw      IS 'Immutable original payload references, collector health, quarantine.';
COMMENT ON SCHEMA core     IS 'Incidents, datasets, entities, data assets, immutable versioned records and typed values.';
COMMENT ON SCHEMA analysis IS 'Claims, provenance origins, typed graph, assessment versions, verification tasks, reviews.';
COMMENT ON SCHEMA ml       IS 'Derived model inputs (feature snapshots), labels, model runs, metrics, predictions.';

-- ---------------------------------------------------------------------------------------------
-- Domains
-- ---------------------------------------------------------------------------------------------
CREATE DOMAIN ops.key_text   AS text CHECK (VALUE ~ '^[a-z0-9][a-z0-9_.:/-]{0,126}$');
CREATE DOMAIN ops.sha256_hex AS text CHECK (VALUE ~ '^[0-9a-f]{64}$');

-- ---------------------------------------------------------------------------------------------
-- Server-controlled metadata and clock
-- ---------------------------------------------------------------------------------------------
CREATE TABLE ops.meta (
  key   text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO ops.meta(key, value) VALUES
  ('schema_family', 'fftrust'),
  ('db_profile', 'dev'),                  -- dev | test | live. 'live' can never go back and forbids a fixed clock.
  ('max_future_skew_seconds', '300');     -- tolerated clock skew for observation times in live data

CREATE TABLE ops.clock (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  mode      text NOT NULL DEFAULT 'system' CHECK (mode IN ('system','fixed')),
  fixed_at  timestamptz,
  CHECK ((mode = 'fixed') = (fixed_at IS NOT NULL))
);
INSERT INTO ops.clock DEFAULT VALUES;
COMMENT ON TABLE ops.clock IS
  'Injectable clock for deterministic tests. mode=fixed is refused when ops.meta db_profile=live. '
  'Only the owner/test harness may write it (see 0090_security.sql).';

CREATE FUNCTION ops.server_now() RETURNS timestamptz
LANGUAGE sql VOLATILE AS $$
  SELECT CASE WHEN mode = 'fixed' THEN fixed_at ELSE clock_timestamp() END FROM ops.clock
$$;

CREATE FUNCTION ops.guard_clock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mode = 'fixed' AND (SELECT value FROM ops.meta WHERE key = 'db_profile') = 'live' THEN
    RAISE EXCEPTION 'a fixed clock is not allowed on a live-profile database' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_clock_guard BEFORE INSERT OR UPDATE ON ops.clock FOR EACH ROW EXECUTE FUNCTION ops.guard_clock();

CREATE FUNCTION ops.guard_meta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.key = 'db_profile' THEN
    IF OLD.value = 'live' AND NEW.value <> 'live' THEN
      RAISE EXCEPTION 'a live-profile database cannot be downgraded' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.value = 'live' AND (SELECT mode FROM ops.clock) = 'fixed' THEN
      RAISE EXCEPTION 'reset the clock to system before marking the database live' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_meta_guard BEFORE UPDATE ON ops.meta FOR EACH ROW EXECUTE FUNCTION ops.guard_meta();

-- ---------------------------------------------------------------------------------------------
-- Generic trigger helpers
-- ---------------------------------------------------------------------------------------------
-- Overwrite a server-owned timestamp column on INSERT, whatever the client sent.
-- usage: CREATE TRIGGER ... BEFORE INSERT ON t FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('ingested_at');
CREATE FUNCTION ops.stamp_server_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW := jsonb_populate_record(NEW, jsonb_build_object(TG_ARGV[0], ops.server_now()));
  RETURN NEW;
END $$;

CREATE FUNCTION ops.forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

-- Makes a table append-only (no UPDATE / DELETE / TRUNCATE) for every role, including the owner.
CREATE PROCEDURE ops.make_append_only(p_table regclass) LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('CREATE TRIGGER trg_append_only_row BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation()', p_table);
  EXECUTE format('CREATE TRIGGER trg_append_only_trunc BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION ops.forbid_mutation()', p_table);
END $$;

-- ---------------------------------------------------------------------------------------------
-- Reference registries (data, so a new hazard/model never needs a migration for a new label)
-- ---------------------------------------------------------------------------------------------
CREATE TABLE ref.roles (
  role_key    ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.roles VALUES
  ('public_reader',     'Reads intentionally public, redacted assessments'),
  ('reporter',          'Submits observations under their own identity; submissions enter review'),
  ('facility_operator', 'Updates permitted properties of assigned facilities'),
  ('responder',         'Submits located observations and acts on assigned tasks'),
  ('reviewer',          'Reviews observations/identity matches within an assigned scope'),
  ('analyst',           'Read-only analysis, replay and model evaluation'),
  ('source_admin',      'Manages approved connectors and source configuration'),
  ('collector',         'Service: ingestion worker'),
  ('engine',            'Service: assessment / model worker'),
  ('admin',             'Manages roles and protected configuration');

CREATE TABLE ops.actors (
  actor_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_key    ops.key_text NOT NULL UNIQUE,
  kind         text NOT NULL CHECK (kind IN ('human','service','system')),
  role_key     text NOT NULL REFERENCES ref.roles,
  display_name text,
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT ops.server_now()
);
COMMENT ON TABLE ops.actors IS
  'Attribution only. The authoritative identity/role comes from verified credentials in the API layer; '
  'a role stored here is never trusted from a client request.';

CREATE TABLE ops.audit_events (
  audit_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT ops.server_now(),
  actor_id    bigint REFERENCES ops.actors,
  action      text NOT NULL,
  object_ref  text,
  outcome     text NOT NULL CHECK (outcome IN ('allowed','denied','error')),
  detail      jsonb NOT NULL DEFAULT '{}'      -- identifiers and reason codes only: no secrets, no personal data
);
CREATE TRIGGER trg_audit_stamp BEFORE INSERT ON ops.audit_events
  FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('occurred_at');
CALL ops.make_append_only('ops.audit_events');

-- Data provenance class of INPUT data.
CREATE TABLE ref.data_modes (
  data_mode   ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.data_modes VALUES
  ('live',      'Actually collected by this system as events happened; local receipt time is genuine'),
  ('archive',   'Historical real observations imported later; local ingestion time is NOT the historical receipt time'),
  ('synthetic', 'Fictional/prepared scenario data; must stay labelled and isolated from live evidence');

-- How "known at time T" is decided.
CREATE TABLE ref.knowledge_bases (
  knowledge_basis ops.key_text PRIMARY KEY,
  description     text NOT NULL
);
INSERT INTO ref.knowledge_bases VALUES
  ('local_receipt',           'core.records.ingested_at: when this system actually received the version'),
  ('historical_availability', 'core.records.available_at: verified public availability of that specific version'),
  ('observation_time',        'observed_end: archive replay with past-only features; makes NO claim about emergency-time delivery'),
  ('scenario_clock',          'core.records.scenario_received_at: receipt time defined by a synthetic scenario');

-- How derived OUTPUTS (assessments, tasks, snapshots, predictions) are produced/isolated.
CREATE TABLE ref.processing_modes (
  mode_key    ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.processing_modes VALUES
  ('live',                 'Current operation: live data, local receipt knowledge, cutoff = server now'),
  ('local_replay',         'Re-run of live data as the system knew it at an earlier time'),
  ('historical_replay',    'Archive data as publicly available at the time (needs verified available_at)'),
  ('retrospective_causal', 'Archive data, past-only features; no claim about authentic emergency-time delivery'),
  ('synthetic_scenario',   'Fictional scenario driven by its own clock'),
  ('experimental',         'Isolated experiments; outputs never promoted to authority');

CREATE TABLE ref.mode_bases (
  mode_key        text NOT NULL REFERENCES ref.processing_modes,
  knowledge_basis text NOT NULL REFERENCES ref.knowledge_bases,
  PRIMARY KEY (mode_key, knowledge_basis)
);
INSERT INTO ref.mode_bases VALUES
  ('live','local_receipt'), ('local_replay','local_receipt'),
  ('historical_replay','historical_availability'),
  ('retrospective_causal','observation_time'),
  ('synthetic_scenario','scenario_clock'),
  ('experimental','local_receipt'), ('experimental','historical_availability'),
  ('experimental','observation_time'), ('experimental','scenario_clock');

CREATE TABLE ref.mode_data (
  mode_key  text NOT NULL REFERENCES ref.processing_modes,
  data_mode text NOT NULL REFERENCES ref.data_modes,
  PRIMARY KEY (mode_key, data_mode)
);
INSERT INTO ref.mode_data VALUES
  ('live','live'), ('local_replay','live'),
  ('historical_replay','archive'), ('retrospective_causal','archive'),
  ('synthetic_scenario','synthetic'),
  ('experimental','live'), ('experimental','archive'), ('experimental','synthetic');
COMMENT ON TABLE ref.mode_data IS 'Which input data modes each processing mode may read. Enforced by triggers on evidence/snapshot membership.';

CREATE TABLE ref.record_kinds (
  record_kind ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.record_kinds VALUES
  ('measurement','Sensor/instrument reading'), ('state','Reported state of an entity'),
  ('alert','Warning / bulletin with lifecycle'), ('forecast','Forecast ISSUED BY A SOURCE (our own model output lives in ml.predictions)'),
  ('document','Narrative report'), ('media','Image/video evidence'),
  ('aggregate','Interval or area aggregate'), ('event','Discrete event (e.g. earthquake, river rise)'),
  ('inventory','Listing/inventory entry; not a measurement');

CREATE TABLE ref.claim_kinds (
  claim_kind  ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.claim_kinds VALUES
  ('observation','A direct measurement/observation'), ('estimate','A derived estimate'),
  ('forecast','A source-issued forecast'), ('official_instruction','An official instruction'),
  ('unresolved_report','A report not yet reviewed or resolved');

CREATE TABLE ref.entity_types (
  entity_type ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.entity_types VALUES
  ('station','Sensor station / gauge / buoy'), ('road','Road segment'), ('shelter','Shelter'),
  ('building','Building / structure'), ('water_body','River / reach / coast'),
  ('region','Administrative or analysis area'), ('hazard_event','Earthquake, tsunami, fire, flood event'),
  ('condition_event','A change in condition (e.g. river rise) that can trigger reassessment'),
  ('decision_requirement','A decision that depends on properties of other entities'),
  ('person_group','Population group'), ('other','Other operational object');

CREATE TABLE ref.units (
  unit_key       ops.key_text PRIMARY KEY,
  dimension      text NOT NULL,
  symbol         text NOT NULL,
  to_base_factor double precision NOT NULL DEFAULT 1,
  to_base_offset double precision NOT NULL DEFAULT 0
);
INSERT INTO ref.units(unit_key, dimension, symbol, to_base_factor, to_base_offset) VALUES
  ('m','length','m',1,0), ('cm','length','cm',0.01,0), ('mm','length','mm',0.001,0), ('ft','length','ft',0.3048,0),
  ('count','count','#',1,0), ('percent','ratio','%',0.01,0), ('deg_c','temperature','°C',1,0),
  ('m3_s','discharge','m³/s',1,0);

CREATE TABLE ref.variables (
  variable_key      ops.key_text PRIMARY KEY,
  display_name      text NOT NULL,
  value_kind        text NOT NULL CHECK (value_kind IN ('continuous','count','categorical')),
  dimension         text,                         -- must match the unit's dimension when a unit is used
  canonical_unit    text REFERENCES ref.units,
  allowed_values    text[],                       -- categorical vocabularies
  valid_min         double precision,
  valid_max         double precision,
  default_aggregation text NOT NULL DEFAULT 'instantaneous'
    CHECK (default_aggregation IN ('instantaneous','interval_total','cumulative_total','interval_mean','interval_max','interval_min')),
  causal_policy     text NOT NULL DEFAULT 'causal_ok'
    CHECK (causal_policy IN ('causal_ok','retrospective_only','label_only')),
  hazard_domain     text,
  description       text,
  CHECK (value_kind <> 'categorical' OR allowed_values IS NOT NULL),
  CHECK (value_kind = 'categorical' OR canonical_unit IS NOT NULL OR value_kind = 'count')
);
COMMENT ON COLUMN ref.variables.causal_policy IS
  'causal_ok: usable in past-only features. retrospective_only: derived with future-fitted data (e.g. a tide fit extending past the event); '
  'label_only: only ever a target.';
INSERT INTO ref.variables(variable_key, display_name, value_kind, dimension, canonical_unit, allowed_values, valid_min, valid_max, causal_policy, hazard_domain, description) VALUES
  ('water_column_height','Water column height above sensor','continuous','length','m',NULL,0,20000,'causal_ok','tsunami','DART raw bottom-pressure water column, metres'),
  ('dart_fitted_tide','Published fitted tide (retrospective)','continuous','length','m',NULL,NULL,NULL,'retrospective_only','tsunami','NOAA fitted tide; the fit extends beyond the March 2011 event'),
  ('dart_residual','Published residual (retrospective)','continuous','length','m',NULL,NULL,NULL,'retrospective_only','tsunami','raw minus fitted tide; inherits the future-fit problem'),
  ('gauge_height','River gauge height','continuous','length','m',NULL,NULL,NULL,'causal_ok','flood','Stage at a river gauge'),
  ('river_trend','River trend','categorical',NULL,NULL,ARRAY['rising','steady','falling'],NULL,NULL,'causal_ok','flood','Relevant-change signal for dependent road assessments'),
  ('accessibility','Accessibility (roads)','categorical',NULL,NULL,ARRAY['open','restricted','blocked'],NULL,NULL,'causal_ok','flood','Road accessibility; qualify with direction/section in scope'),
  ('operational_status','Operational status','categorical',NULL,NULL,ARRAY['open','closed','full_intake_paused'],NULL,NULL,'causal_ok',NULL,'Facility operating status; independent of capacity and access'),
  ('capacity_remaining','Remaining capacity','count','count','count',NULL,0,1000000,'causal_ok',NULL,'Remaining spaces; fast-changing'),
  ('warning_lifecycle','Warning lifecycle state','categorical',NULL,NULL,ARRAY['issued','updated','cancelled','expired'],NULL,NULL,'causal_ok',NULL,'Message lifecycle. Expiry is NOT an all-clear.'),
  ('access_to_shelter','Access to shelter (decision)','categorical',NULL,NULL,ARRAY['supported','needs_reconfirmation','unsupported','unknown'],NULL,NULL,'causal_ok',NULL,'Decision-requirement status derived by the assessment engine');

CREATE TABLE ref.reason_codes (
  code        text PRIMARY KEY CHECK (code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  category    text NOT NULL,
  description text NOT NULL
);
INSERT INTO ref.reason_codes VALUES
  ('OBSERVATION_AGE_EXCEEDS_RULE','freshness','Observation older than the configured rule'),
  ('RELEVANT_CHANGE_AFTER_OBSERVATION','relevant_change','A relevant condition changed after the last observation'),
  ('CRITICAL_DEPENDENCY_NEEDS_RECONFIRMATION','dependency','A decision depends on a property that needs reconfirmation'),
  ('COMPARABLE_DISAGREEMENT','conflict','Comparable claims disagree'),
  ('REPORTING_GAP','coverage','Expected update missing'),
  ('SINGLE_ORIGIN_ONLY','provenance','All support traces to one origin'),
  ('UNREVIEWED_REPORT_PRESENT','review','A newer unreviewed report exists'),
  ('LIFECYCLE_CANCELLED','lifecycle','Source cancelled the message'),
  ('NO_OBSERVATION','coverage','No eligible observation'),
  ('MODEL_RECONFIRMATION_FLAG','model','Forecast suggests the latest reading may not represent the horizon');

CREATE TABLE ref.quality_flags (
  flag        ops.key_text PRIMARY KEY,
  description text NOT NULL
);
INSERT INTO ref.quality_flags VALUES
  ('time_unknown','No usable observation time'), ('time_inferred','Observation time inferred, not stated'),
  ('time_interval','Observation time is an interval'), ('future_time','Observation time later than receipt'),
  ('geometry_missing','Geometry absent'), ('unit_converted','Value converted from the original unit'),
  ('extra_field_unverified','Source field present with unverified meaning; preserved, not interpreted'),
  ('forward_filled','Value carried forward, not a fresh observation'), ('imputed','Value imputed'),
  ('out_of_range','Outside the variable''s declared range'), ('provider_flagged','Provider quality flag set');
