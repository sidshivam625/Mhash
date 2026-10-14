-- Database-level privilege boundaries (defense in depth behind the API's own authorization).
-- Denied cases assert SQLSTATE 42501 (insufficient_privilege); each is paired with a legitimate case
-- that must still work. Covers S03, S05, S08, S09, S13, S21, S36-ish write paths, S42.
BEGIN;
SELECT test.set_clock('2026-10-14T06:00:00Z');

INSERT INTO core.organizations(org_key, name, kind) VALUES ('sec-org', 'Sec org', 'other');
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, requires_review)
  SELECT 'sec-reports', 'public reports', org_id, 'live', 'manual', true FROM core.organizations WHERE org_key = 'sec-org';
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES ('sec-road', 'road', 'Road', 'live');
INSERT INTO ops.actors(actor_key, kind, role_key) VALUES ('sec-reviewer', 'human', 'reviewer');
INSERT INTO raw.collector_configs(dataset_id, adapter_key, allowed_hosts, max_payload_bytes, timeout_seconds)
  SELECT dataset_id, 'noop', ARRAY['api.example.org'], 1048576, 30 FROM core.datasets WHERE dataset_key = 'sec-reports';

-- ---- public-facing API role --------------------------------------------------------------------
SELECT test.works_as('legitimate public submission: record with allowed columns', 'ft_api',
  $$INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                             observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, (SELECT entity_id FROM core.entities WHERE entity_key='sec-road'), 'report-1', 'v1', 'state', 'live',
           '2026-10-14T05:50:00Z', '2026-10-14T05:50:00Z', 'exact', '{"note":"<script>alert(1)</script>"}', repeat('a',64), 'api-1'
    FROM core.datasets WHERE dataset_key='sec-reports'$$);
SELECT test.eq('server stamped the receipt of the API submission', (SELECT ingested_at FROM core.records WHERE logical_record_key='report-1'), '2026-10-14T06:00:00Z'::timestamptz);
SELECT test.eq('untrusted markup is stored as inert data, unchanged (encoding is the renderer''s job)',
  (SELECT payload->>'note' FROM core.records WHERE logical_record_key='report-1'), '<script>alert(1)</script>');

SELECT test.raises_as('S10 API cannot write the receipt time column', 'ft_api',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, ingested_at, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'forge-1', 'v1', 'state', 'live', 'unknown', '2026-10-14T05:59:59Z', '{}', repeat('b',64), 'api-1' FROM core.datasets WHERE dataset_key='sec-reports'$$, '42501');
SELECT test.raises_as('API cannot assert verified availability', 'ft_api',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, available_at, available_at_basis, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'forge-2', 'v1', 'state', 'live', 'unknown', '2026-10-14T05:00:00Z', 'assumed', '{}', repeat('b',64), 'api-1' FROM core.datasets WHERE dataset_key='sec-reports'$$, '42501');
SELECT test.raises_as('API cannot choose the scenario clock (synthetic receipt)', 'ft_api',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, scenario_received_at, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'forge-3', 'v1', 'state', 'live', 'unknown', '2026-10-14T05:00:00Z', '{}', repeat('b',64), 'api-1' FROM core.datasets WHERE dataset_key='sec-reports'$$, '42501');
SELECT test.raises_as('S09 API cannot UPDATE evidence', 'ft_api', $$UPDATE core.records SET payload = '{}'$$, '42501');
SELECT test.raises_as('S09 API cannot DELETE evidence', 'ft_api', $$DELETE FROM core.records$$, '42501');

SELECT test.works_as('legitimate claim from a submission (untrusted origin DECLARATION only)', 'ft_api',
  $$INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, scope_key, value_text, declared_origin_key)
    SELECT r.record_id, (SELECT entity_id FROM core.entities WHERE entity_key='sec-road'), 'accessibility', 'unresolved_report', '', 'blocked', 'inspection-001'
    FROM core.records r WHERE r.logical_record_key='report-1'$$);
SELECT test.eq('the declared origin is stored but verified_origin_id stays NULL', (SELECT declared_origin_key = 'inspection-001' AND verified_origin_id IS NULL FROM analysis.claims), true);
INSERT INTO analysis.origins(origin_key, verified, verification_method, verified_by)
  SELECT 'trusted-origin', true, 'owner-setup', actor_id FROM ops.actors WHERE actor_key = 'sec-reviewer';
SELECT test.raises_as('S13 API cannot attach a VERIFIED origin to its own claim', 'ft_api',
  $$INSERT INTO analysis.claims(record_id, entity_id, variable_key, claim_kind, scope_key, value_text, verified_origin_id)
    SELECT r.record_id, (SELECT entity_id FROM core.entities WHERE entity_key='sec-road'), 'accessibility', 'observation', 'forged-scope', 'open', (SELECT origin_id FROM analysis.origins LIMIT 1)
    FROM core.records r WHERE r.logical_record_key='report-1'$$, '42501');
SELECT test.raises_as('S09 API cannot create origins', 'ft_api', $$INSERT INTO analysis.origins(origin_key) VALUES ('mine')$$, '42501');
SELECT test.raises_as('S21 API cannot create graph relations', 'ft_api',
  $$INSERT INTO analysis.relations(from_node_id, to_node_id, relation_type, method) SELECT 1, 2, 'MAY_AFFECT', 'x'$$, '42501');
SELECT test.raises_as('S09 API cannot write assessments', 'ft_api',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT entity_id, 'accessibility', 'live', 'local_receipt', now(), now(), 'x', repeat('c',64) FROM core.entities LIMIT 1$$, '42501');
SELECT test.raises_as('API cannot write model output', 'ft_api',
  $$INSERT INTO ml.predictions(entity_id, variable_key, run_mode, knowledge_basis, forecast_origin_at, input_cutoff, target_at, horizon_seconds, model_status)
    SELECT entity_id, 'water_column_height', 'live', 'local_receipt', now(), now(), now() + interval '15 minutes', 900, 'not_run' FROM core.entities LIMIT 1$$, '42501');
SELECT test.raises_as('API has no access to raw payload storage', 'ft_api', $$SELECT * FROM raw.objects$$, '42501');
SELECT test.raises_as('API cannot read source credentials/config', 'ft_api', $$SELECT * FROM raw.collector_configs$$, '42501');
SELECT test.raises_as('API cannot move the clock', 'ft_api', $$UPDATE ops.clock SET mode='fixed', fixed_at='2020-01-01T00:00:00Z'$$, '42501');
SELECT test.raises_as('API cannot alter the database profile', 'ft_api', $$UPDATE ops.meta SET value='dev' WHERE key='db_profile'$$, '42501');
SELECT test.raises_as('API cannot resolve a task or change its status (S17)', 'ft_api', $$UPDATE analysis.verification_tasks SET status = 'resolved'$$, '42501');
SELECT test.raises_as('API cannot create tasks', 'ft_api',
  $$INSERT INTO analysis.verification_tasks(task_key, dedupe_key, entity_id, variable_key, run_mode, required_observation, priority_policy)
    SELECT 'x', 'x', entity_id, 'accessibility', 'live', 'x', 'x' FROM core.entities LIMIT 1$$, '42501');

-- Review events are append-only for everyone, and the audit log is write-once for the API.
SELECT test.works_as('legitimate reviewer action recorded by the API', 'ft_api',
  $$INSERT INTO analysis.review_events(reviewer_id, decision, claim_id, rationale)
    SELECT (SELECT actor_id FROM ops.actors WHERE actor_key='sec-reviewer'), 'needs_info', claim_id, 'Needs a photo' FROM analysis.claims LIMIT 1$$);
SELECT test.works_as('audit events can be appended', 'ft_api',
  $$INSERT INTO ops.audit_events(action, object_ref, outcome, detail) VALUES ('review.create', 'claim:1', 'allowed', '{"reason":"needs_info"}')$$);
SELECT test.raises_as('audit events cannot be edited', 'ft_api', $$UPDATE ops.audit_events SET outcome='denied'$$, '42501');
SELECT test.raises('audit events cannot be edited even by the owner', $$UPDATE ops.audit_events SET outcome='denied'$$, '23000');

-- ---- collector / engine / analyst / admin ---------------------------------------------------------
SELECT test.works_as('collector can preserve a raw object', 'ft_collector',
  $$INSERT INTO raw.objects(dataset_id, sha256, byte_size, media_type, storage_uri) SELECT dataset_id, repeat('d',64), 10, 'text/plain', 'objects/d/dd.txt' FROM core.datasets WHERE dataset_key='sec-reports'$$);
SELECT test.raises_as('collector cannot write assessments', 'ft_collector',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT entity_id, 'accessibility', 'live', 'local_receipt', now(), now(), 'x', repeat('c',64) FROM core.entities LIMIT 1$$, '42501');
SELECT test.raises_as('collector cannot create tasks or relations', 'ft_collector', $$INSERT INTO analysis.relations(from_node_id,to_node_id,relation_type,method) SELECT 1,2,'MAY_AFFECT','x'$$, '42501');
SELECT test.raises_as('collector cannot edit source configuration', 'ft_collector',
  $$UPDATE raw.collector_configs SET enabled = true$$, '42501');
SELECT test.works_as('engine can write an assessment', 'ft_engine',
  $$INSERT INTO analysis.assessment_versions(entity_id, variable_key, run_mode, knowledge_basis, evaluated_at, evidence_cutoff, rule_version, input_hash)
    SELECT entity_id, 'accessibility', 'live', 'local_receipt', '2026-10-14T06:00:00Z', '2026-10-14T06:00:00Z', 'rules-v1', repeat('e',64) FROM core.entities WHERE entity_key='sec-road'$$);
SELECT test.raises_as('engine cannot write source records', 'ft_engine',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'eng', 'v1', 'state', 'live', 'unknown', '{}', repeat('f',64), 'x' FROM core.datasets LIMIT 1$$, '42501');
SELECT test.raises_as('engine cannot change source configuration', 'ft_engine', $$UPDATE raw.collector_configs SET enabled = true$$, '42501');
SELECT test.raises_as('analyst is read-only', 'ft_analyst', $$INSERT INTO ops.actors(actor_key, kind, role_key) VALUES ('x','human','admin')$$, '42501');
SELECT test.works_as('analyst can read evidence', 'ft_analyst', $$SELECT count(*) FROM analysis.claims$$);
SELECT test.raises_as('analyst cannot read collector configuration', 'ft_analyst', $$SELECT * FROM raw.collector_configs$$, '42501');
SELECT test.works_as('admin can register a collector', 'ft_admin',
  $$INSERT INTO raw.collector_configs(dataset_id, adapter_key, allowed_hosts, max_payload_bytes, timeout_seconds)
    SELECT dataset_id, 'noop', ARRAY['example.org'], 1000, 10 FROM core.datasets d WHERE dataset_key='sec-reports' AND NOT EXISTS (SELECT 1 FROM raw.collector_configs c WHERE c.dataset_id=d.dataset_id)$$);
SELECT test.raises_as('admin cannot write evidence', 'ft_admin',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'adm', 'v1', 'state', 'live', 'unknown', '{}', repeat('f',64), 'x' FROM core.datasets LIMIT 1$$, '42501');

-- ---- collector configuration guards (SSRF / secrets) ---------------------------------------------
SELECT test.raises('S28 a collector must have a destination allowlist',
  $$INSERT INTO raw.collector_configs(dataset_id, adapter_key, allowed_hosts, max_payload_bytes, timeout_seconds)
    SELECT dataset_id, 'x', ARRAY[]::text[], 1000, 10 FROM core.datasets LIMIT 1$$, '23514');
SELECT test.raises('S40 an inline secret/URL is not accepted as a credential reference',
  $$INSERT INTO raw.collector_configs(dataset_id, adapter_key, credential_ref, allowed_hosts, max_payload_bytes, timeout_seconds)
    SELECT dataset_id, 'x', 'API_KEY=abc123', ARRAY['example.org'], 1000, 10 FROM core.datasets LIMIT 1$$, '23514');
SELECT test.raises('S37 a collector must declare payload and time limits',
  $$INSERT INTO raw.collector_configs(dataset_id, adapter_key, allowed_hosts, max_payload_bytes, timeout_seconds)
    SELECT dataset_id, 'x', ARRAY['example.org'], 0, 10 FROM core.datasets LIMIT 1$$, '23514');
SELECT test.raises('S32 stored object references cannot traverse paths',
  $$INSERT INTO raw.objects(dataset_id, sha256, byte_size, storage_uri) SELECT dataset_id, repeat('1',64), 1, '../../etc/passwd' FROM core.datasets LIMIT 1$$, '23514');
SELECT test.raises('raw objects are immutable', $$UPDATE raw.objects SET byte_size = 0$$, '23000');
SELECT test.raises('S31 a checksum must be a 64-char hex digest',
  $$INSERT INTO raw.objects(dataset_id, sha256, byte_size, storage_uri) SELECT dataset_id, 'not-a-hash', 1, 'objects/x' FROM core.datasets LIMIT 1$$, '23514');

ROLLBACK;
