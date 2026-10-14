-- module: catalog
-- requires: base
--
-- What exists in the world and who publishes data about it: organizations, incidents (many-to-many
-- with records/entities), datasets (publisher vs upstream producer), entities (operational objects)
-- and namespaced aliases. Entities are stations/roads/shelters/buildings/events - NOT files.

CREATE TABLE core.organizations (
  org_id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_key         ops.key_text NOT NULL UNIQUE,
  name            text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('government','agency','research','ngo','media','private','community','synthetic','other')),
  -- Set by an administrator only (never from request data). 'unassessed' until someone reviews it.
  authority_class text NOT NULL DEFAULT 'unassessed'
    CHECK (authority_class IN ('unassessed','official','scientific','operational','media','community','synthetic')),
  url             text,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT ops.server_now()
);

CREATE TABLE core.incidents (
  incident_id  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_key ops.key_text NOT NULL UNIQUE,
  name         text NOT NULL,
  hazard_type  text NOT NULL,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','archived')),
  data_mode    text NOT NULL REFERENCES ref.data_modes,
  visibility   text NOT NULL DEFAULT 'restricted' CHECK (visibility IN ('public','restricted')),
  started_at   timestamptz,
  ended_at     timestamptz,
  description  text,
  created_at   timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at)
);
COMMENT ON COLUMN core.incidents.visibility IS 'Scope hook: every list/lookup/export must filter on it (see docs/database/security-model.md).';

-- Cascading hazards are separate incidents linked here, not forced into one row.
CREATE TABLE core.incident_relations (
  parent_incident_id bigint NOT NULL REFERENCES core.incidents,
  child_incident_id  bigint NOT NULL REFERENCES core.incidents,
  relation_type      text NOT NULL CHECK (relation_type IN ('triggered','part_of','concurrent','related')),
  evidence           text,
  PRIMARY KEY (parent_incident_id, child_incident_id, relation_type),
  CHECK (parent_incident_id <> child_incident_id)
);

CREATE TABLE core.datasets (
  dataset_id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_key            ops.key_text NOT NULL UNIQUE,
  title                  text NOT NULL,
  publisher_org_id       bigint NOT NULL REFERENCES core.organizations,
  producer_org_id        bigint REFERENCES core.organizations,   -- upstream producer, when different from publisher
  source_url             text,
  license_terms          text,
  access_terms           text,
  data_mode              text NOT NULL REFERENCES ref.data_modes,
  update_mode            text NOT NULL CHECK (update_mode IN ('scheduled','event_driven','static_archive','manual')),
  expected_cadence_seconds integer CHECK (expected_cadence_seconds > 0),
  known_latency_seconds  integer CHECK (known_latency_seconds >= 0),
  timestamp_semantics    text,                                   -- what the source's times actually mean
  geographic_scope       text,
  historical_availability text,
  requires_review        boolean NOT NULL DEFAULT false,         -- manual/public sources: claims are unreviewed until a review event
  fallback_fixture       text,
  notes                  text,
  active                 boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT ops.server_now(),
  -- A static archive has no live heartbeat requirement.
  CHECK (update_mode <> 'static_archive' OR expected_cadence_seconds IS NULL)
);

CREATE TABLE core.entities (
  entity_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_key        ops.key_text NOT NULL UNIQUE,                -- stable internal id used by APIs/fixtures
  entity_type       text NOT NULL REFERENCES ref.entity_types,
  name              text NOT NULL,
  data_mode         text NOT NULL REFERENCES ref.data_modes,
  geom              geometry(Geometry, 4326),                    -- NULL when location is unsupported; never guessed
  geometry_basis    text,                                        -- e.g. surveyed | nominal | prepared_demo_asset
  attributes        jsonb NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT ops.server_now(),
  CHECK (geom IS NULL OR (ST_IsValid(geom) AND ST_NPoints(geom) <= 100000)),   -- bounded geometry complexity
  CHECK (geom IS NULL OR geometry_basis IS NOT NULL)
);
CREATE INDEX entities_geom_gist ON core.entities USING gist (geom);
CREATE INDEX entities_type_idx  ON core.entities (entity_type);

CREATE FUNCTION core.guard_entity_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_key <> OLD.entity_key OR NEW.entity_type <> OLD.entity_type OR NEW.data_mode <> OLD.data_mode THEN
    RAISE EXCEPTION 'entity key, type and data_mode are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_entity_identity BEFORE UPDATE ON core.entities FOR EACH ROW EXECUTE FUNCTION core.guard_entity_identity();

CREATE TABLE core.entity_incidents (
  entity_id   bigint NOT NULL REFERENCES core.entities,
  incident_id bigint NOT NULL REFERENCES core.incidents,
  role        text NOT NULL DEFAULT 'involved',
  PRIMARY KEY (entity_id, incident_id)
);

-- Provider/layer-namespaced identifiers. Nearby coordinates or similar names alone never confirm identity.
CREATE TABLE core.entity_aliases (
  alias_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_id    bigint NOT NULL REFERENCES core.entities,
  namespace    text NOT NULL,                                    -- e.g. 'ndbc:station', 'usgs:site', 'osm:way'
  alias        text NOT NULL,
  status       text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','confirmed','rejected')),
  match_method text NOT NULL CHECK (match_method IN ('explicit_id','curated','name_match','spatial_match','model_suggested')),
  match_score  double precision CHECK (match_score BETWEEN 0 AND 1),
  evidence     jsonb NOT NULL DEFAULT '{}',
  reviewed_by  bigint REFERENCES ops.actors,
  created_at   timestamptz NOT NULL DEFAULT ops.server_now(),
  UNIQUE (namespace, alias, entity_id),
  CHECK (status <> 'confirmed' OR match_method IN ('explicit_id','curated') OR reviewed_by IS NOT NULL)
);
-- A provider id resolves to at most one CONFIRMED entity.
CREATE UNIQUE INDEX entity_aliases_one_confirmed ON core.entity_aliases (namespace, alias) WHERE status = 'confirmed';
