-- module: trust
-- requires: base, catalog, raw, records
--
-- Assertions, not documents: one claim = one (entity, property, scope) statement linked to the record
-- it came from. Origins model INDEPENDENCE: copies of one upstream observation share an origin, and a
-- client-declared origin can never become a verified one.

CREATE TABLE analysis.origins (
  origin_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  origin_key          ops.key_text NOT NULL UNIQUE,
  description         text,
  verified            boolean NOT NULL DEFAULT false,
  verification_method text,
  verified_by         bigint REFERENCES ops.actors,
  verified_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (NOT verified OR (verification_method IS NOT NULL AND verified_by IS NOT NULL))
);
CREATE FUNCTION analysis.origins_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_at := ops.server_now();
  NEW.verified_at := CASE WHEN NEW.verified THEN ops.server_now() END;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_origins_before_insert BEFORE INSERT ON analysis.origins FOR EACH ROW EXECUTE FUNCTION analysis.origins_before_insert();
CALL ops.make_append_only('analysis.origins');

-- Source quality is several separate dimensions, never one score. Append-only: a new row supersedes.
CREATE TABLE analysis.source_profiles (
  profile_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id               bigint NOT NULL REFERENCES core.organizations,
  dataset_id           bigint REFERENCES core.datasets,
  variable_key         text REFERENCES ref.variables,
  authority_class      text,                                  -- authority to speak for this property
  competence_note      text,                                  -- competence for the property
  measurement_method   text,
  typical_delay_seconds integer CHECK (typical_delay_seconds >= 0),
  basis                text NOT NULL CHECK (basis IN ('assumption','expert_judgement','calibrated')),
  reviewed_by          bigint REFERENCES ops.actors,
  recorded_at          timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (basis <> 'calibrated' OR reviewed_by IS NOT NULL)
);
COMMENT ON TABLE analysis.source_profiles IS
  'Authority, competence, method and delay are kept apart. Reliability is updated only from temporally aligned adjudicated outcomes (ml.labels), never from unreviewed feedback.';
CALL ops.make_append_only('analysis.source_profiles');

CREATE TABLE analysis.claims (
  claim_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id          bigint NOT NULL REFERENCES core.records,
  entity_id          bigint NOT NULL REFERENCES core.entities,
  variable_key       text NOT NULL REFERENCES ref.variables,
  claim_kind         text NOT NULL REFERENCES ref.claim_kinds,
  scope_key          text NOT NULL DEFAULT '' CHECK (length(scope_key) <= 256),   -- canonical qualifier string, e.g. 'dir=eastbound;section=bridge approach'
  qualifiers         jsonb NOT NULL DEFAULT '{}',
  value_num          double precision,
  value_text         text,
  unit_key           text REFERENCES ref.units,
  -- Per-claim observation time: one document can assert things observed at different moments.
  -- Defaults to the record's when omitted.
  observed_start     timestamptz,
  observed_end       timestamptz,
  observed_time_quality text,
  valid_from         timestamptz,                             -- source-asserted applicability, not proof of truth
  valid_to           timestamptz,
  declared_origin_key text,                                   -- UNTRUSTED: what the submitter/source says
  verified_origin_id bigint REFERENCES analysis.origins,      -- TRUSTED: set only by server-side processing (column grants)
  data_mode          text REFERENCES ref.data_modes,          -- always forced to the record's
  created_at         timestamptz NOT NULL DEFAULT ops.server_now(),
  UNIQUE (record_id, entity_id, variable_key, scope_key),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from),
  CHECK (observed_end IS NULL OR observed_start IS NULL OR observed_end >= observed_start)
);
CREATE INDEX claims_entity_var_time ON analysis.claims (entity_id, variable_key, observed_end DESC);
CREATE INDEX claims_record          ON analysis.claims (record_id);
CREATE INDEX claims_origin          ON analysis.claims (verified_origin_id) WHERE verified_origin_id IS NOT NULL;

CREATE FUNCTION analysis.claims_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r core.records; e core.entities;
BEGIN
  SELECT * INTO r FROM core.records WHERE record_id = NEW.record_id;
  SELECT * INTO e FROM core.entities WHERE entity_id = NEW.entity_id;
  IF NEW.data_mode IS NOT NULL AND NEW.data_mode <> r.data_mode THEN
    RAISE EXCEPTION 'claim data_mode must equal its record''s (%)', r.data_mode USING ERRCODE = 'check_violation';
  END IF;
  NEW.data_mode := r.data_mode;
  -- synthetic entities and synthetic evidence stay together
  IF (e.data_mode = 'synthetic') <> (r.data_mode = 'synthetic') THEN
    RAISE EXCEPTION 'synthetic and non-synthetic data cannot be mixed in one claim' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.observed_end IS NULL AND NEW.observed_start IS NULL THEN
    NEW.observed_start := r.observed_start;
    NEW.observed_end   := r.observed_end;
    NEW.observed_time_quality := coalesce(NEW.observed_time_quality, r.observed_time_quality);
  END IF;
  NEW.observed_time_quality := coalesce(NEW.observed_time_quality, 'unknown');
  NEW.created_at := ops.server_now();
  PERFORM ref.check_value(NEW.variable_key, NEW.value_num, NEW.value_text, NEW.unit_key);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_claims_before_insert BEFORE INSERT ON analysis.claims FOR EACH ROW EXECUTE FUNCTION analysis.claims_before_insert();
CALL ops.make_append_only('analysis.claims');

-- Persisted comparison result so a conflict can show BOTH sides with the reason for the classification.
CREATE TABLE analysis.comparisons (
  comparison_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  claim_a_id     bigint NOT NULL REFERENCES analysis.claims,
  claim_b_id     bigint NOT NULL REFERENCES analysis.claims,
  classification text NOT NULL CHECK (classification IN
    ('compatible','direct_contradiction','possible_state_change','numerical_discrepancy',
     'spatial_mismatch','semantic_mismatch','supersession','unresolved')),
  reason         text NOT NULL,
  rule_version   text NOT NULL,
  computed_at    timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (claim_a_id < claim_b_id),
  UNIQUE (claim_a_id, claim_b_id, rule_version)
);
COMMENT ON TABLE analysis.comparisons IS
  'Comparability is decided before disagreement is flagged: same entity/property/scope/units/applicable time. "Open" and "full" are compatible.';
CALL ops.make_append_only('analysis.comparisons');
