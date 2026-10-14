-- module: trust
-- requires: base, catalog, raw, records
--
-- Versioned assessments. An assessment never overwrites evidence; it records WHAT was evaluated, as of
-- WHEN, under WHICH mode/knowledge basis, with WHICH rule version, citing the exact claims it used.

CREATE TABLE analysis.freshness_rules (
  rule_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  variable_key    text NOT NULL REFERENCES ref.variables,
  entity_type     text REFERENCES ref.entity_types,        -- NULL = any entity type
  max_age_seconds integer NOT NULL CHECK (max_age_seconds > 0),
  threshold_basis text NOT NULL CHECK (threshold_basis IN ('product_rule','expert_assumption','calibrated_estimate')),
  rule_version    text NOT NULL,
  notes           text,
  UNIQUE (variable_key, entity_type, rule_version)
);
COMMENT ON COLUMN analysis.freshness_rules.threshold_basis IS
  'Every threshold says whether it is a product rule, an expert assumption, or a calibrated estimate - the UI must show it.';
CALL ops.make_append_only('analysis.freshness_rules');

CREATE TABLE analysis.assessment_versions (
  assessment_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_id         bigint NOT NULL REFERENCES core.entities,
  variable_key      text NOT NULL REFERENCES ref.variables,
  run_mode          text NOT NULL,
  knowledge_basis   text NOT NULL,
  evaluated_at      timestamptz NOT NULL,
  evidence_cutoff   timestamptz NOT NULL,
  rule_version      text NOT NULL,
  model_version     text,
  input_hash        ops.sha256_hex NOT NULL,                -- hash of the exact evidence set => idempotent re-evaluation
  flags             text[] NOT NULL DEFAULT '{}',
  reason_codes      text[] NOT NULL DEFAULT '{}',
  latest_received_claim_id bigint REFERENCES analysis.claims,
  latest_accepted_claim_id bigint REFERENCES analysis.claims,
  observation_age_seconds  double precision CHECK (observation_age_seconds >= 0),
  delivery_delay_seconds   double precision CHECK (delivery_delay_seconds >= 0),
  independent_origin_count integer CHECK (independent_origin_count >= 0),
  uncertainty       jsonb NOT NULL DEFAULT '{}',
  -- Never a free-floating percentage: only meaningful with a validated, calibrated target.
  probability_current_state double precision CHECK (probability_current_state BETWEEN 0 AND 1),
  calibration_status text NOT NULL DEFAULT 'not_applicable_rule_assessment'
    CHECK (calibration_status IN ('not_applicable_rule_assessment','not_evaluated','uncalibrated','calibrated')),
  supersedes_assessment_id bigint REFERENCES analysis.assessment_versions,
  generated_at      timestamptz NOT NULL DEFAULT ops.server_now(),
  FOREIGN KEY (run_mode, knowledge_basis) REFERENCES ref.mode_bases (mode_key, knowledge_basis),
  CHECK (evidence_cutoff <= evaluated_at),
  CHECK (probability_current_state IS NULL OR calibration_status = 'calibrated'),
  UNIQUE (entity_id, variable_key, run_mode, knowledge_basis, evidence_cutoff, rule_version, input_hash)
);
CREATE INDEX assessments_lookup ON analysis.assessment_versions (entity_id, variable_key, run_mode, evaluated_at DESC);

CREATE FUNCTION analysis.assessment_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE skew interval;
BEGIN
  NEW.generated_at := ops.server_now();
  skew := make_interval(secs => (SELECT value::int FROM ops.meta WHERE key = 'max_future_skew_seconds'));
  IF NEW.run_mode = 'live' AND NEW.evaluated_at > NEW.generated_at + skew THEN
    RAISE EXCEPTION 'a live assessment cannot be evaluated in the future; the live clock is not a request parameter'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_assessment_before_insert BEFORE INSERT ON analysis.assessment_versions FOR EACH ROW EXECUTE FUNCTION analysis.assessment_before_insert();
CALL ops.make_append_only('analysis.assessment_versions');

CREATE TABLE analysis.assessment_evidence (
  assessment_id bigint NOT NULL REFERENCES analysis.assessment_versions,
  claim_id      bigint NOT NULL REFERENCES analysis.claims,
  role          text NOT NULL CHECK (role IN ('supporting','contradicting','trigger','context','latest_received','latest_accepted')),
  PRIMARY KEY (assessment_id, claim_id, role)
);
-- An assessment may cite only evidence that (a) its mode may read and (b) was KNOWN by its cutoff.
CREATE FUNCTION analysis.assessment_evidence_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a analysis.assessment_versions; c analysis.claims; k timestamptz;
BEGIN
  SELECT * INTO a FROM analysis.assessment_versions WHERE assessment_id = NEW.assessment_id;
  SELECT * INTO c FROM analysis.claims WHERE claim_id = NEW.claim_id;
  IF NOT EXISTS (SELECT 1 FROM ref.mode_data WHERE mode_key = a.run_mode AND data_mode = c.data_mode) THEN
    RAISE EXCEPTION 'mode % may not use % evidence', a.run_mode, c.data_mode USING ERRCODE = 'check_violation';
  END IF;
  SELECT knowledge_at INTO k FROM core.record_knowledge WHERE record_id = c.record_id AND knowledge_basis = a.knowledge_basis;
  IF k IS NULL THEN
    RAISE EXCEPTION 'evidence is not knowable under basis %', a.knowledge_basis USING ERRCODE = 'check_violation';
  END IF;
  IF k > a.evidence_cutoff THEN
    RAISE EXCEPTION 'evidence known at % is after the assessment cutoff %', k, a.evidence_cutoff USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_assessment_evidence_before_insert BEFORE INSERT ON analysis.assessment_evidence FOR EACH ROW EXECUTE FUNCTION analysis.assessment_evidence_before_insert();
CALL ops.make_append_only('analysis.assessment_evidence');

-- Decisions affected by this assessment (decision_requirement entities).
CREATE TABLE analysis.assessment_decisions (
  assessment_id      bigint NOT NULL REFERENCES analysis.assessment_versions,
  decision_entity_id bigint NOT NULL REFERENCES core.entities,
  PRIMARY KEY (assessment_id, decision_entity_id)
);
CALL ops.make_append_only('analysis.assessment_decisions');
