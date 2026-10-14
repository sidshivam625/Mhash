-- module: bridge_ml_trust
-- requires: trust, ml
--
-- Optional join between the two independent modules. A statistics-only deployment (base, catalog,
-- raw, records, ml) never installs this; a trust-only deployment never installs ml.

-- Claim-consistency style labels point at the claim being judged.
CREATE TABLE ml.label_claims (
  label_id bigint NOT NULL REFERENCES ml.labels,
  claim_id bigint NOT NULL REFERENCES analysis.claims,
  PRIMARY KEY (label_id, claim_id)
);
CALL ops.make_append_only('ml.label_claims');

-- A successful prediction can support an assessment (e.g. recommend reconfirmation). It can never become
-- a claim, an observation or an official instruction: this table is the ONLY path from ml to analysis.
CREATE TABLE analysis.assessment_predictions (
  assessment_id bigint NOT NULL REFERENCES analysis.assessment_versions,
  prediction_id bigint NOT NULL REFERENCES ml.predictions,
  role          text NOT NULL DEFAULT 'context' CHECK (role IN ('context','reconfirmation_flag')),
  PRIMARY KEY (assessment_id, prediction_id)
);
CREATE FUNCTION analysis.assessment_predictions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ml.predictions; a analysis.assessment_versions;
BEGIN
  SELECT * INTO p FROM ml.predictions WHERE prediction_id = NEW.prediction_id;
  SELECT * INTO a FROM analysis.assessment_versions WHERE assessment_id = NEW.assessment_id;
  IF p.model_status <> 'succeeded' THEN
    RAISE EXCEPTION 'only successful predictions can be referenced (status %)', p.model_status USING ERRCODE = 'check_violation';
  END IF;
  IF (p.run_mode, p.knowledge_basis) IS DISTINCT FROM (a.run_mode, a.knowledge_basis) THEN
    RAISE EXCEPTION 'prediction and assessment must share mode and knowledge basis' USING ERRCODE = 'check_violation';
  END IF;
  IF p.input_cutoff > a.evidence_cutoff THEN
    RAISE EXCEPTION 'prediction used inputs newer than the assessment cutoff' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_assessment_predictions_before_insert BEFORE INSERT ON analysis.assessment_predictions
  FOR EACH ROW EXECUTE FUNCTION analysis.assessment_predictions_before_insert();
CALL ops.make_append_only('analysis.assessment_predictions');
