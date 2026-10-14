-- Records: server-owned time, immutability, idempotency, data-mode separation, future-time quarantine.
-- Covers A03/A14 (idempotent retry), A09 (malformed/future time), S09-S11, S18, S42-S43.
BEGIN;

INSERT INTO core.organizations(org_key, name, kind) VALUES ('t-org', 'Test org', 'other');
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode)
  SELECT 't-live', 'live ds', org_id, 'live', 'scheduled' FROM core.organizations WHERE org_key = 't-org';
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode)
  SELECT 't-arch', 'archive ds', org_id, 'archive', 'static_archive' FROM core.organizations WHERE org_key = 't-org';
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES ('t-station', 'station', 'T', 'live');

-- A record with a CLIENT-SUPPLIED fake receipt time. The server must overwrite it.
SELECT test.set_clock('2026-10-14T06:00:00Z');
INSERT INTO core.records(dataset_id, entity_id, logical_record_key, version_key, record_kind, data_mode,
                         observed_start, observed_end, observed_time_quality, ingested_at, payload, content_sha256, normalization_version)
SELECT d.dataset_id, e.entity_id, 'obs-1', 'v1', 'measurement', 'live',
       '2026-10-14T05:00:00Z', '2026-10-14T05:00:00Z', 'exact', '2001-01-01T00:00:00Z',   -- forged "fresh" or back-dated receipt
       '{}', repeat('a', 64), 'n1'
FROM core.datasets d, core.entities e WHERE d.dataset_key = 't-live' AND e.entity_key = 't-station';
SELECT test.eq('S10 client cannot set ingested_at (server stamps it)',
               (SELECT ingested_at FROM core.records WHERE logical_record_key = 'obs-1'), '2026-10-14T06:00:00Z'::timestamptz);

-- Immutability for every role, including the owner.
SELECT test.raises('records cannot be UPDATEd', $$UPDATE core.records SET payload = '{"x":1}'$$, '23000');
SELECT test.raises('records cannot be DELETEd',  $$DELETE FROM core.records$$, '23000');
SELECT test.raises('records cannot be TRUNCATEd', $$TRUNCATE core.records CASCADE$$, '23000');
SELECT test.raises('upsert-as-update is blocked (ON CONFLICT DO UPDATE)',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'obs-1', 'v1', 'measurement', 'live', 'unknown', '{"evil":1}', repeat('b',64), 'n1' FROM core.datasets WHERE dataset_key='t-live'
    ON CONFLICT (dataset_id, logical_record_key, version_key) DO UPDATE SET payload = EXCLUDED.payload$$, '23000');

-- A03/A14: re-importing the same version later (a retry) is a no-op, not a second row with a new "freshness".
SELECT test.set_clock('2026-10-14T09:00:00Z');
INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, 'obs-1', 'v1', 'measurement', 'live', 'unknown', '{}', repeat('a',64), 'n2-newer-normalizer'
FROM core.datasets WHERE dataset_key = 't-live'
ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING;
SELECT test.eq('retry with a newer normalization version creates no new source version',
               (SELECT count(*)::int FROM core.records WHERE logical_record_key = 'obs-1'), 1);
SELECT test.eq('retry did not move the receipt time',
               (SELECT ingested_at FROM core.records WHERE logical_record_key = 'obs-1'), '2026-10-14T06:00:00Z'::timestamptz);

-- A genuine source revision is a NEW version row; the old one stays.
INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, source_updated_at,
                         observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, 'obs-1', 'v2', 'measurement', 'live', '2026-10-14T08:00:00Z',
       '2026-10-14T05:00:00Z', '2026-10-14T05:00:00Z', 'exact', '{}', repeat('c',64), 'n1'
FROM core.datasets WHERE dataset_key = 't-live';
SELECT test.eq('source revision keeps both versions', (SELECT count(*)::int FROM core.records WHERE logical_record_key = 'obs-1'), 2);

-- S11 / A09: an observation time later than receipt cannot make evidence younger.
SELECT test.set_clock('2026-10-14T06:00:00Z');
SELECT test.raises('S11 far-future observation time is rejected for live data',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'future', 'v1', 'measurement', 'live', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 'exact', '{}', repeat('d',64), 'n1'
    FROM core.datasets WHERE dataset_key='t-live'$$, '23514');
SELECT test.raises('A09 unknown time must not carry timestamps (no invented evidence time)',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'bad-time', 'v1', 'measurement', 'live', '2026-10-14T05:00:00Z', 'unknown', '{}', repeat('d',64), 'n1'
    FROM core.datasets WHERE dataset_key='t-live'$$, '23514');
SELECT test.raises('A09 an exact time requires both bounds',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'no-time', 'v1', 'measurement', 'live', 'exact', '{}', repeat('d',64), 'n1' FROM core.datasets WHERE dataset_key='t-live'$$, '23514');
SELECT test.raises('available_at needs a stated basis',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, available_at, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'av', 'v1', 'measurement', 'archive', '2011-03-01T00:00:00Z', '2011-03-01T00:00:00Z', 'exact', '2011-03-01T00:05:00Z', '{}', repeat('d',64), 'n1'
    FROM core.datasets WHERE dataset_key='t-arch'$$, '23514');
SELECT test.raises('information cannot be available before it was observed',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, available_at, available_at_basis, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'av2', 'v1', 'measurement', 'archive', '2011-03-01T00:00:00Z', '2011-03-01T00:00:00Z', 'exact', '2011-02-28T00:00:00Z', 'assumed', '{}', repeat('d',64), 'n1'
    FROM core.datasets WHERE dataset_key='t-arch'$$, '23514');

-- Archive data keeps its OWN receipt time: a 2011 observation imported "now" is not back-dated to 2011.
INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, payload, content_sha256, normalization_version)
SELECT dataset_id, 'old-1', 'v1', 'measurement', 'archive', '2011-03-01T00:00:00Z', '2011-03-01T00:00:00Z', 'exact', '{}', repeat('e',64), 'n1'
FROM core.datasets WHERE dataset_key = 't-arch';
SELECT test.eq('archive record ingested_at is the real import time, not 2011',
               (SELECT ingested_at FROM core.records WHERE logical_record_key = 'old-1'), '2026-10-14T06:00:00Z'::timestamptz);

-- Data-mode separation: a record cannot claim a different mode than its dataset.
SELECT test.raises('S22 record data_mode must match its dataset',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'mode-mix', 'v1', 'measurement', 'live', 'unknown', '{}', repeat('f',64), 'n1' FROM core.datasets WHERE dataset_key='t-arch'$$, '23514');
SELECT test.raises('scenario receipt time is only valid for synthetic data',
  $$INSERT INTO core.records(dataset_id, logical_record_key, version_key, record_kind, data_mode, observed_start, observed_end, observed_time_quality, scenario_received_at, payload, content_sha256, normalization_version)
    SELECT dataset_id, 'sc', 'v1', 'measurement', 'live', '2026-10-14T05:00:00Z', '2026-10-14T05:00:00Z', 'exact', '2026-10-14T05:01:00Z', '{}', repeat('f',64), 'n1' FROM core.datasets WHERE dataset_key='t-live'$$, '23514');

-- Typed values: unit/dimension/vocabulary enforcement and finiteness.
SELECT test.raises('S31 non-finite number rejected',
  $$INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, normalization_version)
    SELECT record_id, 'water_column_height', 'NaN', 'm', 'n1' FROM core.records LIMIT 1$$, '23514');
SELECT test.raises('wrong-dimension unit rejected (metres variable given a count)',
  $$INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, normalization_version)
    SELECT record_id, 'water_column_height', 1.0, 'count', 'n1' FROM core.records LIMIT 1$$, '23514');
SELECT test.raises('numeric value without a unit rejected',
  $$INSERT INTO core.record_values(record_id, variable_key, value_num, normalization_version)
    SELECT record_id, 'water_column_height', 1.0, 'n1' FROM core.records LIMIT 1$$, '23514');
SELECT test.raises('categorical value outside its vocabulary rejected',
  $$INSERT INTO core.record_values(record_id, variable_key, value_text, normalization_version)
    SELECT record_id, 'accessibility', 'flooded-ish', 'n1' FROM core.records LIMIT 1$$, '23514');
INSERT INTO core.record_values(record_id, variable_key, value_num, unit_key, normalization_version, original_value_text, original_unit)
SELECT record_id, 'water_column_height', 5800.123, 'm', 'n1', '5800.123', 'm' FROM core.records WHERE logical_record_key = 'old-1';
SELECT test.eq('legitimate typed value is accepted', (SELECT count(*)::int FROM core.record_values), 1);
SELECT test.raises('values are immutable', $$UPDATE core.record_values SET value_num = 0$$, '23000');
SELECT test.raises('values cannot be deleted', $$DELETE FROM core.record_values$$, '23000');

-- Record links: only one retraction, nothing else mutable.
INSERT INTO core.record_links(from_record_id, to_record_id, link_type, method)
SELECT a.record_id, b.record_id, 'supersedes', 'provider_reference'
FROM core.records a, core.records b WHERE a.logical_record_key = 'obs-1' AND a.version_key = 'v2' AND b.logical_record_key = 'obs-1' AND b.version_key = 'v1';
SELECT test.raises('link method cannot be rewritten', $$UPDATE core.record_links SET method = 'forged'$$, '23000');
SELECT test.raises('links cannot be deleted', $$DELETE FROM core.record_links$$, '23000');
SELECT test.raises('self links rejected',
  $$INSERT INTO core.record_links(from_record_id, to_record_id, link_type, method) SELECT record_id, record_id, 'duplicate', 'x' FROM core.records LIMIT 1$$, '23514');

-- Clock safety (S22): a live database can never use a fixed clock.
SELECT test.raises('fixed clock refused once the database is marked live',
  $$UPDATE ops.meta SET value = 'live' WHERE key = 'db_profile'$$, '23000');
UPDATE ops.clock SET mode = 'system', fixed_at = NULL;
UPDATE ops.meta SET value = 'live' WHERE key = 'db_profile';
SELECT test.raises('live profile forbids setting a fixed clock', $$UPDATE ops.clock SET mode='fixed', fixed_at='2020-01-01T00:00:00Z'$$, '23000');
SELECT test.raises('live profile cannot be downgraded', $$UPDATE ops.meta SET value = 'dev' WHERE key = 'db_profile'$$, '23000');

ROLLBACK;
