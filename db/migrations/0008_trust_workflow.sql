-- module: trust
-- requires: base, catalog, raw, records
--
-- Verification tasks, reviews, coverage inventories and the canonical freshness query.
-- A task is resolved only through the real review/evidence policy - never by a client status flag.

CREATE TABLE ref.task_statuses (
  status text PRIMARY KEY
);
INSERT INTO ref.task_statuses VALUES ('proposed'),('assigned'),('in_progress'),('submitted'),('reviewed'),('resolved'),('cancelled');

CREATE TABLE ref.task_transitions (
  from_status text NOT NULL REFERENCES ref.task_statuses,
  to_status   text NOT NULL REFERENCES ref.task_statuses,
  PRIMARY KEY (from_status, to_status)
);
INSERT INTO ref.task_transitions VALUES
  ('proposed','assigned'), ('proposed','cancelled'),
  ('assigned','in_progress'), ('assigned','proposed'), ('assigned','cancelled'),
  ('in_progress','submitted'), ('in_progress','cancelled'),
  ('submitted','reviewed'), ('submitted','in_progress'),
  ('reviewed','resolved'), ('reviewed','in_progress');

CREATE TABLE analysis.verification_tasks (
  task_id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_key          ops.key_text NOT NULL UNIQUE,
  dedupe_key        text NOT NULL UNIQUE,                       -- e.g. entity|variable|reason|trigger => one task per need
  entity_id         bigint NOT NULL REFERENCES core.entities,
  variable_key      text NOT NULL REFERENCES ref.variables,
  run_mode          text NOT NULL REFERENCES ref.processing_modes,
  required_observation text NOT NULL,
  reason_codes      text[] NOT NULL DEFAULT '{}',
  priority_policy   text NOT NULL,
  priority_rank     integer CHECK (priority_rank > 0),
  priority_factors  jsonb NOT NULL DEFAULT '{}',                -- decision importance, uncertainty, change, age, gap, info gain, cost
  status            text NOT NULL DEFAULT 'proposed' REFERENCES ref.task_statuses,
  assigned_role     text REFERENCES ref.roles,
  assigned_actor_id bigint REFERENCES ops.actors,
  created_from_assessment_id bigint REFERENCES analysis.assessment_versions,
  desired_observation_after  timestamptz,
  due_at            timestamptz,
  expected_result_delay_seconds integer CHECK (expected_result_delay_seconds >= 0),
  created_at        timestamptz NOT NULL DEFAULT ops.server_now(),
  updated_at        timestamptz NOT NULL DEFAULT ops.server_now()
);
CREATE INDEX tasks_status ON analysis.verification_tasks (status, priority_rank);

CREATE TABLE analysis.task_decisions (
  task_id            bigint NOT NULL REFERENCES analysis.verification_tasks,
  decision_entity_id bigint NOT NULL REFERENCES core.entities,
  PRIMARY KEY (task_id, decision_entity_id)
);

ALTER TABLE analysis.nodes ADD CONSTRAINT nodes_task_fk FOREIGN KEY (task_id) REFERENCES analysis.verification_tasks;

-- Reviews: append-only evidence of who decided what, and why.
CREATE TABLE analysis.review_events (
  review_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reviewer_id bigint NOT NULL REFERENCES ops.actors,
  decision    text NOT NULL CHECK (decision IN ('accept','reject','needs_info','resolve','match_confirm','match_reject')),
  claim_id    bigint REFERENCES analysis.claims,
  task_id     bigint REFERENCES analysis.verification_tasks,
  alias_id    bigint REFERENCES core.entity_aliases,
  rationale   text NOT NULL CHECK (length(rationale) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (num_nonnulls(claim_id, task_id, alias_id) = 1),
  CHECK (CASE WHEN decision IN ('accept','reject','needs_info') THEN claim_id IS NOT NULL
              WHEN decision = 'resolve' THEN task_id IS NOT NULL
              ELSE alias_id IS NOT NULL END)
);
CREATE TRIGGER trg_review_stamp BEFORE INSERT ON analysis.review_events FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('created_at');
CALL ops.make_append_only('analysis.review_events');

CREATE TABLE analysis.review_evidence (
  review_id bigint NOT NULL REFERENCES analysis.review_events,
  claim_id  bigint NOT NULL REFERENCES analysis.claims,
  PRIMARY KEY (review_id, claim_id)
);
CALL ops.make_append_only('analysis.review_evidence');

CREATE TABLE analysis.task_resolutions (
  task_id         bigint PRIMARY KEY REFERENCES analysis.verification_tasks,
  review_id       bigint NOT NULL REFERENCES analysis.review_events,
  resolution_kind text NOT NULL CHECK (resolution_kind IN ('evidence','documented_other')),
  resolved_at     timestamptz NOT NULL DEFAULT ops.server_now()
);
CREATE FUNCTION analysis.task_resolutions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e analysis.review_events;
BEGIN
  SELECT * INTO e FROM analysis.review_events WHERE review_id = NEW.review_id;
  IF e.decision <> 'resolve' OR e.task_id IS DISTINCT FROM NEW.task_id THEN
    RAISE EXCEPTION 'resolution must cite a resolve review of the same task' USING ERRCODE = 'check_violation';
  END IF;
  NEW.resolved_at := ops.server_now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_task_resolutions_before_insert BEFORE INSERT ON analysis.task_resolutions FOR EACH ROW EXECUTE FUNCTION analysis.task_resolutions_before_insert();
CALL ops.make_append_only('analysis.task_resolutions');

-- Status changes: only legal transitions; 'resolved' needs reviewed evidence for the right property and time.
CREATE FUNCTION analysis.tasks_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r analysis.task_resolutions;
BEGIN
  IF to_jsonb(NEW) - ARRAY['status','assigned_role','assigned_actor_id','priority_rank','priority_factors','updated_at','due_at']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['status','assigned_role','assigned_actor_id','priority_rank','priority_factors','updated_at','due_at'] THEN
    RAISE EXCEPTION 'only status, assignment, priority and due date of a task may change' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  NEW.updated_at := ops.server_now();
  IF NEW.status <> OLD.status THEN
    IF NOT EXISTS (SELECT 1 FROM ref.task_transitions WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'illegal task transition % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'resolved' THEN
      SELECT * INTO r FROM analysis.task_resolutions WHERE task_id = NEW.task_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'a task is resolved only by a recorded review resolution' USING ERRCODE = 'check_violation';
      END IF;
      IF r.resolution_kind = 'evidence' AND NOT EXISTS (
           SELECT 1
           FROM analysis.review_evidence ev
           JOIN analysis.claims c ON c.claim_id = ev.claim_id
           WHERE ev.review_id = r.review_id
             AND c.entity_id = NEW.entity_id
             AND c.variable_key = NEW.variable_key
             AND (NEW.desired_observation_after IS NULL OR c.observed_end >= NEW.desired_observation_after)) THEN
        RAISE EXCEPTION 'reviewed evidence must address the task''s entity, property and required observation time'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_tasks_guard_update BEFORE UPDATE ON analysis.verification_tasks FOR EACH ROW EXECUTE FUNCTION analysis.tasks_guard_update();
CREATE TRIGGER trg_tasks_no_delete BEFORE DELETE ON analysis.verification_tasks FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

-- A claim's review state is DERIVED from review events + dataset policy; the claim row never changes.
CREATE VIEW analysis.claim_review_state AS
  SELECT c.claim_id,
         COALESCE(
           (SELECT CASE e.decision WHEN 'accept' THEN 'accepted' ELSE 'rejected' END
              FROM analysis.review_events e
             WHERE e.claim_id = c.claim_id AND e.decision IN ('accept','reject')
             ORDER BY e.review_id DESC LIMIT 1),
           CASE WHEN d.requires_review THEN 'pending' ELSE 'not_required' END) AS review_state
  FROM analysis.claims c
  JOIN core.records r  ON r.record_id = c.record_id
  JOIN core.datasets d ON d.dataset_id = r.dataset_id;

-- Coverage is only meaningful against a DEFINED inventory. Absence of a report is not absence of a hazard.
CREATE TABLE analysis.coverage_inventories (
  inventory_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  inventory_key ops.key_text NOT NULL UNIQUE,
  incident_id   bigint REFERENCES core.incidents,
  layer         text NOT NULL,
  description   text,
  version       integer NOT NULL DEFAULT 1
);
CREATE TABLE analysis.inventory_members (
  inventory_id bigint NOT NULL REFERENCES analysis.coverage_inventories,
  entity_id    bigint NOT NULL REFERENCES core.entities,
  variable_key text NOT NULL REFERENCES ref.variables,
  weight       double precision NOT NULL DEFAULT 1 CHECK (weight > 0),
  criticality  text NOT NULL DEFAULT 'normal' CHECK (criticality IN ('low','normal','high','critical')),
  PRIMARY KEY (inventory_id, entity_id, variable_key)
);

-- ---------------------------------------------------------------------------------------------
-- Canonical freshness query: ONE definition of observation age, delivery delay and independence.
-- Receiver age at t = t - observed_end of the newest ELIGIBLE observation known by t.
--   * an older observation arriving late never replaces a newer one
--   * delivery drops age to the delivery delay, not to zero
--   * copies of one observation do not add independent support (verified origins only are counted)
--   * latest received (any non-rejected) and latest accepted (reviewed / review-not-required) differ
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION analysis.latest_observation(
  p_entity_key text, p_variable text, p_mode text, p_cutoff timestamptz,
  p_basis text DEFAULT NULL, p_scope text DEFAULT '')
RETURNS TABLE (
  latest_received_claim_id    bigint,
  latest_received_observed_end timestamptz,
  latest_accepted_claim_id    bigint,
  accepted_observed_end       timestamptz,
  accepted_knowledge_at       timestamptz,
  accepted_value_num          double precision,
  accepted_value_text         text,
  observation_age             interval,
  delivery_delay              interval,
  time_since_receipt          interval,
  verified_origin_count       integer,
  unverified_claim_count      integer)
LANGUAGE sql STABLE AS $$
  WITH b AS (
    SELECT coalesce(p_basis, (SELECT min(knowledge_basis) FROM ref.mode_bases WHERE mode_key = p_mode)) AS kb
  ), vis AS (
    SELECT c.claim_id, c.observed_end AS obs_end, c.value_num, c.value_text, c.verified_origin_id,
           k.knowledge_at AS known_at, rs.review_state
    FROM analysis.claims c
    JOIN core.entities e ON e.entity_id = c.entity_id AND e.entity_key = p_entity_key
    JOIN core.records_known_at(p_mode, p_cutoff, p_basis) r ON r.record_id = c.record_id
    CROSS JOIN b
    JOIN core.record_knowledge k ON k.record_id = r.record_id AND k.knowledge_basis = b.kb
    JOIN analysis.claim_review_state rs ON rs.claim_id = c.claim_id
    WHERE c.variable_key = p_variable AND c.claim_kind = 'observation'
      AND c.scope_key = p_scope AND c.observed_end IS NOT NULL
  ), recv AS (
    SELECT * FROM vis WHERE review_state <> 'rejected' ORDER BY obs_end DESC, claim_id DESC LIMIT 1
  ), acc AS (
    SELECT * FROM vis WHERE review_state IN ('accepted','not_required') ORDER BY obs_end DESC, claim_id DESC LIMIT 1
  )
  SELECT recv.claim_id, recv.obs_end,
         acc.claim_id, acc.obs_end, acc.known_at, acc.value_num, acc.value_text,
         p_cutoff - acc.obs_end,
         acc.known_at - acc.obs_end,
         p_cutoff - acc.known_at,
         (SELECT count(DISTINCT v.verified_origin_id)::int FROM vis v
           WHERE v.obs_end = acc.obs_end AND v.verified_origin_id IS NOT NULL
             AND v.review_state IN ('accepted','not_required')
             AND v.value_num  IS NOT DISTINCT FROM acc.value_num
             AND v.value_text IS NOT DISTINCT FROM acc.value_text),
         (SELECT count(*)::int FROM vis v
           WHERE v.obs_end = acc.obs_end AND v.verified_origin_id IS NULL
             AND v.review_state IN ('accepted','not_required')
             AND v.value_num  IS NOT DISTINCT FROM acc.value_num
             AND v.value_text IS NOT DISTINCT FROM acc.value_text)
  FROM (SELECT 1) one
  LEFT JOIN recv ON true
  LEFT JOIN acc  ON true
$$;
