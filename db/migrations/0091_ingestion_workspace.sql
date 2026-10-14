-- module: workspace
-- requires: security, trust
-- Application plumbing. No changes to existing evidence contracts.
CREATE SCHEMA workspace;
CREATE TABLE workspace.incident_channels (
  incident_id bigint NOT NULL REFERENCES core.incidents,
  channel text NOT NULL CHECK (channel IN ('public','responder','import')),
  dataset_id bigint NOT NULL REFERENCES core.datasets,
  PRIMARY KEY (incident_id, channel)
);
CREATE TABLE workspace.import_jobs (
  job_id uuid PRIMARY KEY,
  incident_id bigint NOT NULL REFERENCES core.incidents,
  dataset_id bigint NOT NULL REFERENCES core.datasets,
  actor_id bigint NOT NULL REFERENCES ops.actors,
  raw_object_id bigint NOT NULL REFERENCES raw.objects,
  mapping jsonb NOT NULL,
  preview jsonb NOT NULL,
  status text NOT NULL DEFAULT 'preview' CHECK (status IN ('preview','committed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK ((status = 'committed') = (result IS NOT NULL))
);
GRANT USAGE ON SCHEMA workspace TO ft_collector, ft_api, ft_analyst, ft_admin;
GRANT SELECT ON workspace.incident_channels TO ft_collector, ft_api, ft_analyst, ft_admin;
GRANT INSERT, UPDATE ON workspace.incident_channels TO ft_admin;
GRANT SELECT, INSERT ON workspace.import_jobs TO ft_collector;
GRANT UPDATE (status, result) ON workspace.import_jobs TO ft_collector;

-- Reviews are knowledge too: a decision made today must not leak into yesterday's replay.
CREATE FUNCTION analysis.claim_review_state_at(p_cutoff timestamptz)
RETURNS TABLE (claim_id bigint, review_state text)
LANGUAGE sql STABLE AS $$
  SELECT c.claim_id, coalesce(
    (SELECT CASE ev.decision WHEN 'accept' THEN 'accepted' ELSE 'rejected' END
     FROM analysis.review_events ev
     WHERE ev.claim_id=c.claim_id AND ev.decision IN ('accept','reject') AND ev.created_at<=p_cutoff
     ORDER BY ev.created_at DESC, ev.review_id DESC LIMIT 1),
    CASE WHEN d.requires_review THEN 'pending' ELSE 'not_required' END)
  FROM analysis.claims c JOIN core.records r USING(record_id) JOIN core.datasets d USING(dataset_id)
$$;
GRANT EXECUTE ON FUNCTION analysis.claim_review_state_at(timestamptz) TO ft_api, ft_collector, ft_analyst, ft_engine;
CREATE OR REPLACE FUNCTION analysis.latest_observation(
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
    JOIN analysis.claim_review_state_at(p_cutoff) rs ON rs.claim_id = c.claim_id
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

