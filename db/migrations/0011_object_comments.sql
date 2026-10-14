-- module: base
-- requires: base
--
-- Catalog comments for the main tables and query entry points. Applied only to objects whose module is
-- installed, so partial profiles (e.g. statistics-only) still migrate cleanly.

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('core.records',       'Immutable versioned source records. Append-only. Identity = (dataset, logical_record_key, version_key). ingested_at is server-assigned.'),
    ('core.record_values', 'Typed values of a record (variable, value, unit, datum, aggregation, quality). Append-only; normalization_version is not part of source identity.'),
    ('core.entities',      'Operational objects (stations, roads, shelters, decisions, events). NOT files - files are core.data_assets.'),
    ('core.data_assets',   'Files/series a dataset publishes. listed_only until bytes are stored with a locally verified checksum.'),
    ('core.datasets',      'Catalog of data sources: publisher vs upstream producer, update mode, review policy, data_mode.'),
    ('core.record_links',  'Record-level supersedes / derived_from / duplicate / supports / potential_conflict / cancels / corrects links with method and knowledge time.'),
    ('raw.objects',        'Immutable original payload references (storage URI + SHA-256). Bytes live outside the database.'),
    ('raw.collection_events', 'Collector attempts. Collector success is NOT observation freshness; see raw.source_health.'),
    ('raw.source_health',  'Per-dataset health that separates collector failure, stale observations behind a working endpoint, and archives that need no heartbeat.'),
    ('analysis.claims',    'One assertion per (entity, property, scope) from a record. Append-only; review state is derived (analysis.claim_review_state).'),
    ('analysis.origins',   'Units of INDEPENDENCE. Copies of one upstream observation share an origin; only server-verified origins count as independent.'),
    ('analysis.relations', 'Typed graph edges (provenance / evidential / domain / learned / workflow) with applicable and knowledge time. Traverse with analysis.neighborhood().'),
    ('analysis.assessment_versions', 'Versioned assessments. Never overwrite evidence; probability only when calibrated.'),
    ('analysis.verification_tasks',  'Reviewable verification tasks. Deduplicated by dedupe_key; resolved only through a recorded review resolution.'),
    ('ml.feature_snapshots', 'Time-safe model input sets. Sealed snapshots are immutable; arrays/tensors live in files referenced by file_uri.'),
    ('ml.labels',          'Ground truth with label_known_at under a knowledge basis. Predictions are never labels.'),
    ('ml.model_runs',      'One row per finished run (including failed/unavailable). Append-only history.'),
    ('ml.predictions',     'Model output with forecast_origin_at distinct from generated_at. Never observations; no value unless a model succeeded.')
  ) AS t(obj, txt)
  LOOP
    IF to_regclass(r.obj) IS NOT NULL THEN
      EXECUTE format('COMMENT ON %s %s IS %L', CASE WHEN (SELECT relkind FROM pg_class WHERE oid = to_regclass(r.obj)) = 'v' THEN 'VIEW' ELSE 'TABLE' END, r.obj, r.txt);
    END IF;
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
    ('ops.server_now()',
     'Server clock. Honors ops.clock fixed mode (refused on live-profile databases). All server-owned timestamps come from here.'),
    ('core.records_known_at(text,timestamptz,text)',
     'Records a processing mode could know at a cutoff, using the mode''s knowledge basis and allowed data modes. The single door for replay and training reads.'),
    ('core.current_versions_known_at(text,timestamptz,text)',
     'Latest KNOWN version of each logical record at a cutoff; a late-arriving older version never displaces a newer one.'),
    ('analysis.latest_observation(text,text,text,timestamptz,text,text)',
     'Canonical freshness query: observation age, delivery delay, time since receipt, latest received vs latest accepted, verified-origin vs unverified counts.'),
    ('analysis.neighborhood(bigint,integer,integer,integer,timestamptz,text[],text,boolean)',
     'Bounded breadth-first graph neighbourhood. Hard ceilings: depth 6, nodes 1000, fan-out 100. Cycle-safe; knowledge-time filtered when a cutoff is given.'),
    ('analysis.node_of(text,bigint)',
     'Get-or-create the graph node for an entity/claim/record/dataset/task.'),
    ('ml.series_as_of(text,text,text,timestamptz,text,timestamptz,boolean)',
     'Time series visible at a cutoff for one entity/variable. Causal by default: refuses retrospective_only variables unless p_causal => false.'),
    ('ml.labels_for_fit(bigint,timestamptz,text)',
     'Labels eligible to fit a model at a cutoff: already known under the basis and not about the future.'),
    ('ref.check_value(text,double precision,text,text)',
     'Validates a value against its variable: kind, vocabulary, finiteness, unit dimension.')
  ) AS t(sig, txt)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      EXECUTE format('COMMENT ON FUNCTION %s IS %L', r.sig, r.txt);
    END IF;
  END LOOP;
END $$;
