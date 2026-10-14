-- module: trust
-- requires: base, catalog, raw, records
--
-- Typed graph kept in ordinary tables (no graph database needed). Every consequential edge carries
-- provenance, applicable time, KNOWLEDGE time, method and quality status. Traversal is hard-bounded.
-- Three families stay separate: provenance, reviewed domain dependencies, learned/statistical links.

CREATE TABLE ref.relation_types (
  relation_type     text PRIMARY KEY CHECK (relation_type ~ '^[A-Z][A-Z_]{1,40}$'),
  family            text NOT NULL CHECK (family IN ('provenance','evidential','domain','learned','workflow')),
  allowed_from_kinds text[] NOT NULL,
  allowed_to_kinds   text[] NOT NULL,
  description       text NOT NULL
);
INSERT INTO ref.relation_types VALUES
  ('ABOUT',        'provenance', ARRAY['claim','record'],            ARRAY['entity'],            'Claim/record is about an entity (explicit id or reviewed match)'),
  ('DERIVED_FROM', 'provenance', ARRAY['claim','record'],            ARRAY['claim','record'],    'Copy/derivation of an upstream observation'),
  ('SUPERSEDES',   'provenance', ARRAY['claim','record'],            ARRAY['claim','record'],    'Applicable update replaces an earlier version'),
  ('SUPPORTS',     'evidential', ARRAY['claim'],                     ARRAY['claim'],             'Independent comparable support'),
  ('CONTRADICTS',  'evidential', ARRAY['claim'],                     ARRAY['claim'],             'Comparable incompatible assertions'),
  ('MAY_AFFECT',   'domain',     ARRAY['entity'],                    ARRAY['entity'],            'Reviewed domain relation; proximity alone is not enough'),
  ('DEPENDS_ON',   'domain',     ARRAY['entity'],                    ARRAY['entity'],            'A decision requirement depends on another entity''s property'),
  ('VERIFIES',     'workflow',   ARRAY['claim'],                     ARRAY['task'],              'New evidence addresses a verification task'),
  ('ASSOCIATED_WITH','learned',  ARRAY['entity'],                    ARRAY['entity'],            'Statistical association learned from data; never a confirmed physical relation');

CREATE TABLE analysis.nodes (
  node_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_kind  text NOT NULL CHECK (node_kind IN ('entity','claim','record','dataset','task')),
  entity_id  bigint UNIQUE REFERENCES core.entities,
  claim_id   bigint UNIQUE REFERENCES analysis.claims,
  record_id  bigint UNIQUE REFERENCES core.records,
  dataset_id bigint UNIQUE REFERENCES core.datasets,
  task_id    bigint UNIQUE,                                   -- FK added by 0008 when tasks exist
  CHECK (num_nonnulls(entity_id, claim_id, record_id, dataset_id, task_id) = 1),
  CHECK (CASE node_kind WHEN 'entity' THEN entity_id IS NOT NULL WHEN 'claim' THEN claim_id IS NOT NULL
                        WHEN 'record' THEN record_id IS NOT NULL WHEN 'dataset' THEN dataset_id IS NOT NULL
                        WHEN 'task' THEN task_id IS NOT NULL END)
);
CALL ops.make_append_only('analysis.nodes');

CREATE FUNCTION analysis.node_of(p_kind text, p_id bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE col text; nid bigint;
BEGIN
  col := CASE p_kind WHEN 'entity' THEN 'entity_id' WHEN 'claim' THEN 'claim_id' WHEN 'record' THEN 'record_id'
                     WHEN 'dataset' THEN 'dataset_id' WHEN 'task' THEN 'task_id' END;
  IF col IS NULL THEN RAISE EXCEPTION 'unknown node kind %', p_kind USING ERRCODE = 'invalid_parameter_value'; END IF;
  EXECUTE format('SELECT node_id FROM analysis.nodes WHERE %I = $1', col) INTO nid USING p_id;
  IF nid IS NULL THEN
    EXECUTE format('INSERT INTO analysis.nodes(node_kind, %I) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING node_id', col)
      INTO nid USING p_kind, p_id;
    IF nid IS NULL THEN
      EXECUTE format('SELECT node_id FROM analysis.nodes WHERE %I = $1', col) INTO nid USING p_id;
    END IF;
  END IF;
  RETURN nid;
END $$;

CREATE TABLE analysis.relations (
  relation_id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_node_id    bigint NOT NULL REFERENCES analysis.nodes,
  to_node_id      bigint NOT NULL REFERENCES analysis.nodes,
  relation_type   text NOT NULL REFERENCES ref.relation_types,
  applicable_from timestamptz,
  applicable_to   timestamptz,
  known_from      timestamptz NOT NULL DEFAULT ops.server_now(),   -- when the SYSTEM learned of the relation (replay uses this)
  known_to        timestamptz,
  method          text NOT NULL,                                   -- provider_reference | reviewer | rule:dependencies-v1 | model:<id> ...
  evidence        jsonb NOT NULL DEFAULT '{}',
  quality_status  text NOT NULL DEFAULT 'unreviewed' CHECK (quality_status IN ('unreviewed','reviewed','rejected')),
  reviewed_by     bigint REFERENCES ops.actors,
  confidence      double precision CHECK (confidence BETWEEN 0 AND 1),
  rule_version    text,
  created_by      bigint REFERENCES ops.actors,
  CHECK (from_node_id <> to_node_id),
  CHECK (known_to IS NULL OR known_to >= known_from),
  CHECK (applicable_to IS NULL OR applicable_from IS NULL OR applicable_to >= applicable_from),
  CHECK (quality_status <> 'reviewed' OR reviewed_by IS NOT NULL)
);
-- one LIVE edge per (from,to,type,method): duplicate dependencies cannot amplify support or tasks
CREATE UNIQUE INDEX relations_one_live ON analysis.relations (from_node_id, to_node_id, relation_type, method) WHERE known_to IS NULL;
CREATE INDEX relations_from ON analysis.relations (from_node_id, relation_type);
CREATE INDEX relations_to   ON analysis.relations (to_node_id, relation_type);

CREATE FUNCTION analysis.relations_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t ref.relation_types; fk text; tk text;
BEGIN
  SELECT * INTO t FROM ref.relation_types WHERE relation_type = NEW.relation_type;
  SELECT node_kind INTO fk FROM analysis.nodes WHERE node_id = NEW.from_node_id;
  SELECT node_kind INTO tk FROM analysis.nodes WHERE node_id = NEW.to_node_id;
  IF NOT (fk = ANY (t.allowed_from_kinds)) OR NOT (tk = ANY (t.allowed_to_kinds)) THEN
    RAISE EXCEPTION '% cannot connect % -> %', NEW.relation_type, fk, tk USING ERRCODE = 'check_violation';
  END IF;
  NEW.known_from := ops.server_now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_relations_before_insert BEFORE INSERT ON analysis.relations FOR EACH ROW EXECUTE FUNCTION analysis.relations_before_insert();

-- Mutable only for: one retraction (known_to) and one review decision (quality_status/reviewed_by).
CREATE FUNCTION analysis.relations_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed text[];
BEGIN
  SELECT array_agg(k) INTO changed
  FROM jsonb_object_keys(to_jsonb(NEW)) k
  WHERE to_jsonb(NEW) -> k IS DISTINCT FROM to_jsonb(OLD) -> k;
  IF changed IS NULL OR NOT (changed <@ ARRAY['known_to','quality_status','reviewed_by']) THEN
    RAISE EXCEPTION 'relations are immutable except retraction and review' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF 'known_to' = ANY (changed) AND OLD.known_to IS NOT NULL THEN
    RAISE EXCEPTION 'relation already retracted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF ('quality_status' = ANY (changed)) AND OLD.quality_status <> 'unreviewed' THEN
    RAISE EXCEPTION 'relation already reviewed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_relations_update BEFORE UPDATE ON analysis.relations FOR EACH ROW EXECUTE FUNCTION analysis.relations_guard_update();
CREATE TRIGGER trg_relations_delete BEFORE DELETE ON analysis.relations FOR EACH ROW EXECUTE FUNCTION ops.forbid_mutation();

-- Bounded breadth-first neighbourhood. Hard ceilings apply whatever the caller asks for.
--   * a node is expanded once (cycles and duplicate paths cannot re-amplify)
--   * per-node fan-out, total visited nodes and depth are all capped
--   * edges are filtered by KNOWLEDGE time when a cutoff is given (replay-safe)
--   * truncated = true on the last row if a cap stopped the search
CREATE FUNCTION analysis.neighborhood(
  p_start          bigint,
  p_max_depth      integer DEFAULT 3,
  p_max_nodes      integer DEFAULT 200,
  p_max_fanout     integer DEFAULT 25,
  p_cutoff         timestamptz DEFAULT NULL,
  p_relation_types text[] DEFAULT NULL,
  p_direction      text DEFAULT 'both',
  p_exclude_rejected boolean DEFAULT true)
RETURNS TABLE (depth integer, node_id bigint, from_node_id bigint, via_relation_id bigint, truncated boolean)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_depth integer := LEAST(GREATEST(p_max_depth, 0), 6);
  v_nodes integer := LEAST(GREATEST(p_max_nodes, 1), 1000);
  v_fan   integer := LEAST(GREATEST(p_max_fanout, 1), 100);
  visited bigint[] := ARRAY[p_start];
  frontier bigint[] := ARRAY[p_start];
  found   bigint[];
  d       integer;
  rec     record;
  cut     boolean := false;
BEGIN
  IF p_direction NOT IN ('out','in','both') THEN
    RAISE EXCEPTION 'direction must be out, in or both' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  depth := 0; node_id := p_start; from_node_id := NULL; via_relation_id := NULL; truncated := false;
  RETURN NEXT;
  FOR d IN 1..v_depth LOOP
    EXIT WHEN cardinality(frontier) = 0 OR cut;
    found := '{}';
    FOR rec IN
      SELECT f.n AS src, e.relation_id AS rid, e.other AS dst
      FROM unnest(frontier) AS f(n)
      CROSS JOIN LATERAL (
        SELECT r.relation_id,
               CASE WHEN r.from_node_id = f.n THEN r.to_node_id ELSE r.from_node_id END AS other
        FROM analysis.relations r
        WHERE ((p_direction IN ('out','both') AND r.from_node_id = f.n)
            OR (p_direction IN ('in','both')  AND r.to_node_id   = f.n))
          AND (p_relation_types IS NULL OR r.relation_type = ANY (p_relation_types))
          AND (NOT p_exclude_rejected OR r.quality_status <> 'rejected')
          AND ((p_cutoff IS NULL AND r.known_to IS NULL)
            OR (p_cutoff IS NOT NULL AND r.known_from <= p_cutoff AND (r.known_to IS NULL OR r.known_to > p_cutoff)))
        ORDER BY r.relation_id
        LIMIT v_fan
      ) e
    LOOP
      IF rec.dst = ANY (visited) THEN CONTINUE; END IF;
      IF cardinality(visited) >= v_nodes THEN cut := true; EXIT; END IF;
      visited := visited || rec.dst; found := found || rec.dst;
      depth := d; node_id := rec.dst; from_node_id := rec.src; via_relation_id := rec.rid; truncated := false;
      RETURN NEXT;
    END LOOP;
    frontier := found;
  END LOOP;
  IF cut THEN
    depth := -1; node_id := NULL; from_node_id := NULL; via_relation_id := NULL; truncated := true;
    RETURN NEXT;    -- sentinel row: result was cut by the node cap
  END IF;
END $$;
COMMENT ON FUNCTION analysis.neighborhood IS
  'Hard ceilings: depth 6, nodes 1000, fan-out 100. A final sentinel row (depth -1, truncated true) means the node cap cut the search.';
