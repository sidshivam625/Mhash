-- module: security
-- requires: base
--
-- Least-privilege database roles. These are NOLOGIN group roles; deployment creates login roles
-- with passwords from a secret store and grants them one group (never put passwords in the repo):
--     CREATE ROLE svc_collector LOGIN PASSWORD :'pw' IN ROLE ft_collector;
-- The API layer still performs authentication and per-object authorization. These grants are the
-- second line: even a compromised API credential cannot set trusted columns or rewrite evidence.
-- RULE: every later migration that adds a table must add its own GRANTs.

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['ft_collector','ft_engine','ft_api','ft_analyst','ft_admin'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
END $$;

-- Callers who cannot read ops.clock still need a server timestamp; the function only ever returns a time.
ALTER FUNCTION ops.server_now() SECURITY DEFINER SET search_path = pg_catalog, ops;

GRANT USAGE ON SCHEMA ops, ref, core, analysis, ml TO ft_collector, ft_engine, ft_api, ft_analyst, ft_admin;
GRANT USAGE ON SCHEMA raw TO ft_collector, ft_engine, ft_analyst, ft_admin;     -- the public-facing API role gets NO raw access

GRANT SELECT ON ops.meta, ops.actors TO ft_collector, ft_engine, ft_api, ft_analyst, ft_admin;
GRANT SELECT ON ops.audit_events TO ft_analyst, ft_admin;
GRANT SELECT ON ALL TABLES IN SCHEMA ref, core, analysis, ml TO ft_collector, ft_engine, ft_api, ft_analyst, ft_admin;
GRANT SELECT ON ALL TABLES IN SCHEMA raw TO ft_collector, ft_engine, ft_admin;
GRANT SELECT ON raw.objects, raw.collection_events, raw.quarantine, raw.source_health TO ft_analyst;   -- not collector_configs
ALTER DEFAULT PRIVILEGES IN SCHEMA ref, core, analysis, ml GRANT SELECT ON TABLES TO ft_collector, ft_engine, ft_api, ft_analyst, ft_admin;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ops, ref, core, analysis, ml TO ft_collector, ft_engine, ft_api, ft_analyst, ft_admin;

-- Collector / normalizer: writes raw + records + claims, never assessments, tasks or models.
GRANT INSERT ON raw.objects, raw.collection_events, raw.quarantine TO ft_collector;
GRANT UPDATE (status) ON raw.quarantine TO ft_collector;
GRANT INSERT ON core.data_assets, core.records, core.record_values, core.record_links, core.record_incidents, analysis.claims TO ft_collector;

-- API (public-facing): untrusted input. Trusted columns are simply not grantable.
GRANT INSERT (dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode, lifecycle_action,
              observed_start, observed_end, observed_time_quality, issued_at, source_updated_at,
              valid_from, valid_to, expires_at, original_time_text, original_tz, time_precision,
              payload, content_sha256, quality_flags, normalization_version, submitted_by)
  ON core.records TO ft_api;                                   -- no ingested_at / available_at / scenario time / raw links
GRANT INSERT ON core.record_values TO ft_api;
GRANT INSERT (record_id, entity_id, variable_key, claim_kind, scope_key, qualifiers, value_num, value_text, unit_key,
              observed_start, observed_end, observed_time_quality, valid_from, valid_to, declared_origin_key)
  ON analysis.claims TO ft_api;                                -- no verified_origin_id
GRANT INSERT ON analysis.review_events, analysis.review_evidence TO ft_api;
GRANT INSERT (actor_id, action, object_ref, outcome, detail) ON ops.audit_events TO ft_api, ft_collector, ft_engine;
GRANT UPDATE (assigned_role, assigned_actor_id) ON analysis.verification_tasks TO ft_api;

-- Engine: assessments, graph, tasks, models. Cannot write raw or records.
GRANT INSERT ON analysis.origins, analysis.comparisons, analysis.nodes, analysis.relations, analysis.assessment_versions,
                analysis.assessment_evidence, analysis.assessment_decisions, analysis.verification_tasks,
                analysis.task_decisions, analysis.task_resolutions, analysis.assessment_predictions TO ft_engine;
GRANT UPDATE (known_to, quality_status, reviewed_by) ON analysis.relations TO ft_engine;
GRANT UPDATE (status, assigned_role, assigned_actor_id, priority_rank, priority_factors, due_at) ON analysis.verification_tasks TO ft_engine;
GRANT INSERT ON ml.feature_definitions, ml.feature_snapshots, ml.snapshot_features, ml.snapshot_inputs, ml.labels,
                ml.label_claims, ml.model_runs, ml.model_metrics, ml.predictions, ml.target_definitions TO ft_engine;
GRANT UPDATE (sealed_at, input_set_sha256, input_count, file_uri, file_sha256) ON ml.feature_snapshots TO ft_engine;

-- Admin: catalog, source configuration, registries, inventories. Not evidence.
GRANT INSERT, UPDATE ON core.organizations, core.incidents, core.incident_relations, core.datasets, core.entities,
                        core.entity_incidents, core.entity_aliases, raw.collector_configs, analysis.coverage_inventories,
                        analysis.inventory_members, ops.actors TO ft_admin;
GRANT INSERT ON analysis.freshness_rules, analysis.source_profiles, analysis.origins TO ft_admin;
GRANT INSERT, UPDATE ON ref.units, ref.variables, ref.reason_codes, ref.quality_flags, ref.entity_types, ref.record_kinds TO ft_admin;

-- ops.clock and ops.meta are writable by the owner only (test harness / deployment).
