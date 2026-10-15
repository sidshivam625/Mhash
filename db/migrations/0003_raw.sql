-- module: raw
-- requires: base, catalog
--
-- Original bytes (by immutable reference + checksum), what the collector did, and what could not
-- be parsed. Collector health lives here and is deliberately NOT mixed with data freshness:
-- a successful fetch does not prove the observations inside are fresh.

-- Source register operational config (no secrets: credential_ref names a secret held elsewhere).
CREATE TABLE raw.collector_configs (
  dataset_id           bigint PRIMARY KEY REFERENCES core.datasets,
  adapter_key          text NOT NULL,
  credential_ref       text,
  allowed_schemes      text[] NOT NULL DEFAULT ARRAY['https'],
  allowed_hosts        text[] NOT NULL,                        -- fixed destination allowlist (SSRF control)
  max_payload_bytes    bigint NOT NULL CHECK (max_payload_bytes > 0),
  timeout_seconds      integer NOT NULL CHECK (timeout_seconds BETWEEN 1 AND 600),
  max_retries          integer NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 0 AND 10),
  min_interval_seconds integer NOT NULL DEFAULT 30 CHECK (min_interval_seconds >= 1),
  quota_per_day        integer CHECK (quota_per_day > 0),
  failure_policy       text NOT NULL DEFAULT 'backoff_then_flag_gap',
  enabled              boolean NOT NULL DEFAULT false,         -- collectors are opt-in
  CHECK (cardinality(allowed_hosts) > 0),
  CHECK (credential_ref IS NULL OR credential_ref !~ '[=:@ ]')  -- a reference name, not an inline secret/URL
);

CREATE TABLE raw.objects (
  object_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_id    bigint NOT NULL REFERENCES core.datasets,
  sha256        ops.sha256_hex NOT NULL,
  byte_size     bigint NOT NULL CHECK (byte_size >= 0),
  media_type    text,
  storage_uri   text NOT NULL CHECK (storage_uri !~ '(^|[/\\])\.\.([/\\]|$)' AND length(storage_uri) <= 2048),
  source_url    text,
  response_meta jsonb NOT NULL DEFAULT '{}',
  received_at   timestamptz NOT NULL DEFAULT ops.server_now(),   -- server-stamped
  UNIQUE (dataset_id, sha256)
);
COMMENT ON COLUMN raw.objects.storage_uri IS 'Immutable reference to bytes kept outside the database (object store / file). Large files never live in rows.';
CREATE TRIGGER trg_raw_objects_stamp BEFORE INSERT ON raw.objects FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('received_at');
CALL ops.make_append_only('raw.objects');

CREATE TABLE raw.collection_events (
  event_id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_id            bigint NOT NULL REFERENCES core.datasets,
  object_id             bigint REFERENCES raw.objects,
  attempt_started_at    timestamptz NOT NULL,
  attempt_finished_at   timestamptz,
  outcome               text NOT NULL CHECK (outcome IN ('success','http_error','timeout','parse_error','size_exceeded','blocked_destination','rate_limited','skipped')),
  http_status           integer CHECK (http_status BETWEEN 100 AND 599),
  bytes_received        bigint CHECK (bytes_received >= 0),
  record_count          integer CHECK (record_count >= 0),
  latest_observation_at timestamptz,        -- newest OBSERVATION time seen: separate from whether the fetch worked
  retry_of_event_id     bigint REFERENCES raw.collection_events,
  adapter_version       text,
  error_class           text,
  error_detail          text CHECK (length(error_detail) <= 1000),   -- sanitized; never raw headers/secrets
  recorded_at           timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (attempt_finished_at IS NULL OR attempt_finished_at >= attempt_started_at)
);
CREATE INDEX collection_events_dataset_time ON raw.collection_events (dataset_id, attempt_started_at DESC);
CREATE TRIGGER trg_collection_events_stamp BEFORE INSERT ON raw.collection_events FOR EACH ROW EXECUTE FUNCTION ops.stamp_server_time('recorded_at');
CALL ops.make_append_only('raw.collection_events');

CREATE TABLE raw.quarantine (
  quarantine_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_id    bigint NOT NULL REFERENCES core.datasets,
  object_id     bigint REFERENCES raw.objects,
  locator       text,                                         -- line / offset / JSON pointer inside the raw object
  reason_code   text NOT NULL,
  excerpt       text CHECK (length(excerpt) <= 500),          -- short, sanitized
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','repaired','discarded')),
  quarantined_at timestamptz NOT NULL DEFAULT ops.server_now()
);
COMMENT ON TABLE raw.quarantine IS 'Unusable records are kept here with a reason; a missing time is never silently turned into "now".';

-- Source health: collector success and observation freshness are DIFFERENT facts (A08).
--   collector_failing                     last attempt failed (timeout, http error, blocked destination ...)
--   collector_ok_but_observations_stale   fetch works, but the newest observation is older than 2 x expected cadence
--                                         (product rule: the 2 x factor is an assumption, not a calibrated value)
--   static_archive_no_heartbeat           archives have no live heartbeat requirement
-- A responsive endpoint serving old data therefore never looks "healthy".
CREATE VIEW raw.source_health AS
SELECT d.dataset_key,
       d.update_mode,
       d.expected_cadence_seconds,
       la.attempt_started_at                         AS last_attempt_at,
       la.outcome                                    AS last_attempt_outcome,
       ls.attempt_started_at                         AS last_success_at,
       nw.newest_observation_at,
       ops.server_now() - nw.newest_observation_at   AS newest_observation_age,
       CASE
         WHEN d.update_mode = 'static_archive' THEN 'static_archive_no_heartbeat'
         WHEN la.outcome IS NULL                THEN 'never_collected'
         WHEN la.outcome <> 'success'           THEN 'collector_failing'
         WHEN d.expected_cadence_seconds IS NOT NULL
              AND (nw.newest_observation_at IS NULL
                   OR nw.newest_observation_at < ops.server_now() - make_interval(secs => 2 * d.expected_cadence_seconds))
                                                THEN 'collector_ok_but_observations_stale'
         ELSE 'ok'
       END AS health
FROM core.datasets d
LEFT JOIN LATERAL (SELECT e.attempt_started_at, e.outcome FROM raw.collection_events e
                    WHERE e.dataset_id = d.dataset_id ORDER BY e.attempt_started_at DESC, e.event_id DESC LIMIT 1) la ON true
LEFT JOIN LATERAL (SELECT e.attempt_started_at FROM raw.collection_events e
                    WHERE e.dataset_id = d.dataset_id AND e.outcome = 'success' ORDER BY e.attempt_started_at DESC, e.event_id DESC LIMIT 1) ls ON true
LEFT JOIN LATERAL (SELECT max(e.latest_observation_at) AS newest_observation_at FROM raw.collection_events e
                    WHERE e.dataset_id = d.dataset_id AND e.outcome = 'success') nw ON true;
