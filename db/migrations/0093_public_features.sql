-- module: public
-- requires: workspace
-- Plumbing for the public-facing features: per-incident presentation settings, frozen share cards, registered
-- route plans, and a content-free AI usage log. No change to the evidence contracts: everything here either
-- configures how evidence is presented or records what was shown. Places a person pins stay on their device.

CREATE FUNCTION ops.valid_time_zone(p_name text) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_name) $$;

-- Times are shown in the incident's own zone ("as of 10:15"), never the viewer's guess.
CREATE TABLE workspace.incident_settings (
  incident_id      bigint PRIMARY KEY REFERENCES core.incidents,
  time_zone        text NOT NULL CHECK (ops.valid_time_zone(time_zone)),
  default_language text NOT NULL DEFAULT 'en' CHECK (default_language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
  silence_factor   real NOT NULL DEFAULT 3 CHECK (silence_factor BETWEEN 1 AND 20),   -- quiet for N x the usual gap = "silent"
  updated_at       timestamptz NOT NULL DEFAULT ops.server_now()
);
COMMENT ON COLUMN workspace.incident_settings.silence_factor IS
  'A place is called silent when nothing has been reported for this many times its usual reporting gap (or the freshness limit when there is no history).';

-- A share card is a frozen snapshot plus a code. The image prints the snapshot; the QR code opens the LIVE state.
-- Keeping the snapshot is what lets a later screenshot be recognised ("this is our 10:15 card").
CREATE TABLE workspace.share_cards (
  card_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        text NOT NULL UNIQUE CHECK (code ~ '^FF-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  incident_id bigint NOT NULL REFERENCES core.incidents,
  as_of       timestamptz NOT NULL,                       -- evidence cutoff the card was built at
  stale_by    timestamptz,                                -- earliest moment an item on it crosses its freshness limit; NULL = nothing to expire
  language    text NOT NULL DEFAULT 'en',
  items       jsonb NOT NULL,                             -- frozen items: entity, property, value, observed time, claim id, limit
  fingerprint ops.sha256_hex NOT NULL,                    -- hash of items, for identical-card detection
  created_at  timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 20),
  CHECK (stale_by IS NULL OR stale_by >= as_of)
);
CREATE INDEX share_cards_incident_idx ON workspace.share_cards (incident_id, created_at DESC);
CALL ops.make_append_only('workspace.share_cards');

-- Routes: which tracked roads a trip from a zone to a shelter relies on, in travel order.
-- 'plans' = derived by our own corridor planner from the registered road geometry; 'google' = matched from a
-- Routes API response at request time (never stored). Either way the app reports the age of the NEWEST evidence
-- on each road; it never says a route is safe.
CREATE TABLE workspace.route_plans (
  plan_id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id    bigint NOT NULL REFERENCES core.incidents,
  from_entity_id bigint NOT NULL REFERENCES core.entities,
  to_entity_id   bigint NOT NULL REFERENCES core.entities,
  method         text NOT NULL CHECK (method IN ('corridor','registered')),
  length_m       integer CHECK (length_m > 0),
  created_at     timestamptz NOT NULL DEFAULT ops.server_now(),
  UNIQUE (incident_id, from_entity_id, to_entity_id),
  CHECK (from_entity_id <> to_entity_id)
);
CREATE TABLE workspace.route_segments (
  plan_id   bigint NOT NULL REFERENCES workspace.route_plans ON DELETE CASCADE,
  seq       integer NOT NULL CHECK (seq >= 1),
  entity_id bigint NOT NULL REFERENCES core.entities,
  PRIMARY KEY (plan_id, seq),
  UNIQUE (plan_id, entity_id)
);

-- What the AI layer was asked to do, without what it was asked. Public text, voice and screenshots never land here.
CREATE TABLE workspace.ai_usage (
  usage_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT ops.server_now(),
  feature       text NOT NULL CHECK (length(feature) BETWEEN 1 AND 40),
  provider      text NOT NULL,
  model         text NOT NULL,
  outcome       text NOT NULL CHECK (length(outcome) BETWEEN 1 AND 40),
  latency_ms    integer CHECK (latency_ms >= 0),
  input_tokens  integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0)
);
CREATE INDEX ai_usage_at_idx ON workspace.ai_usage (at DESC);

-- Backfill: simulated incidents get the zone of the region they are set in.
INSERT INTO workspace.incident_settings (incident_id, time_zone)
SELECT incident_id, CASE hazard_type WHEN 'flood' THEN 'Asia/Kolkata' WHEN 'tsunami' THEN 'Asia/Tokyo' WHEN 'wildfire' THEN 'America/Los_Angeles' END
FROM core.incidents WHERE data_mode = 'synthetic' AND hazard_type IN ('flood', 'tsunami', 'wildfire')
ON CONFLICT DO NOTHING;

GRANT SELECT ON workspace.incident_settings, workspace.share_cards, workspace.route_plans, workspace.route_segments, workspace.ai_usage
  TO ft_collector, ft_api, ft_analyst, ft_admin;
GRANT INSERT, UPDATE ON workspace.incident_settings TO ft_admin;
GRANT INSERT ON workspace.route_plans, workspace.route_segments TO ft_admin;
GRANT DELETE ON workspace.route_plans, workspace.route_segments TO ft_admin;            -- plans are derived data and can be re-planned
-- The public-facing API role writes cards and usage; it still has no raw-data access.
GRANT INSERT ON workspace.share_cards, workspace.ai_usage TO ft_api;
