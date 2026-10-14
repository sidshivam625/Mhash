-- Catalog rules (identity, aliases, assets, datasets) and source health (A08, A09, A12-ish gap vs failure).
BEGIN;
SELECT test.set_clock('2026-10-14T06:00:00Z');

INSERT INTO core.organizations(org_key, name, kind) VALUES ('cat-pub', 'Publisher', 'agency'), ('cat-prod', 'Producer', 'research');
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES ('e-a', 'station', 'A', 'archive'), ('e-b', 'station', 'B', 'archive');
INSERT INTO ops.actors(actor_key, kind, role_key) VALUES ('cat-reviewer', 'human', 'reviewer');

-- Identity: nearby coordinates / similar names alone cannot confirm an entity.
SELECT test.raises('a spatial or name match cannot be CONFIRMED without a reviewer',
  $$INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method) SELECT entity_id, 'osm:way', '123', 'confirmed', 'spatial_match' FROM core.entities WHERE entity_key='e-a'$$, '23514');
SELECT test.raises('a model suggestion cannot be CONFIRMED without a reviewer',
  $$INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method) SELECT entity_id, 'osm:way', '124', 'confirmed', 'model_suggested' FROM core.entities WHERE entity_key='e-a'$$, '23514');
INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method, match_score)
SELECT entity_id, 'osm:way', '123', 'candidate', 'spatial_match', 0.62 FROM core.entities WHERE entity_key='e-a';
INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method, reviewed_by)
SELECT e.entity_id, 'osm:way', '200', 'confirmed', 'spatial_match', a.actor_id FROM core.entities e, ops.actors a WHERE e.entity_key='e-a' AND a.actor_key='cat-reviewer';
SELECT test.raises('one provider id cannot be CONFIRMED for two entities',
  $$INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method) SELECT entity_id, 'osm:way', '200', 'confirmed', 'explicit_id' FROM core.entities WHERE entity_key='e-b'$$, '23505');
INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method)
SELECT entity_id, 'osm:way', '123', 'candidate', 'name_match' FROM core.entities WHERE entity_key='e-b';
SELECT test.eq('the same candidate id may be proposed for several entities until one is reviewed',
  (SELECT count(*)::int FROM core.entity_aliases WHERE namespace='osm:way' AND alias='123'), 2);
SELECT test.raises('entity identity (key, type, mode) is immutable', $$UPDATE core.entities SET entity_key = 'renamed'$$, '23000');
UPDATE core.entities SET name = 'A (renamed display name)' WHERE entity_key = 'e-a';
SELECT test.eq('display names may change', (SELECT name FROM core.entities WHERE entity_key='e-a'), 'A (renamed display name)');
SELECT test.raises('A09 an invalid (self-intersecting) geometry is rejected, not repaired silently',
  $$INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis)
    VALUES ('bowtie','region','bad','archive', ST_GeomFromText('POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))', 4326), 'x')$$, '23514');
SELECT test.raises('a geometry must say where it came from',
  $$INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom) VALUES ('nobasis','station','x','archive', ST_SetSRID(ST_MakePoint(1,1),4326))$$, '23514');
INSERT INTO core.entities(entity_key, entity_type, name, data_mode) VALUES ('no-geom', 'station', 'location unsupported', 'archive');
SELECT test.ok('A09 missing geometry stays NULL (never invented)', (SELECT geom IS NULL FROM core.entities WHERE entity_key='no-geom'));
INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis)
VALUES ('pt-near','station','near','archive', ST_SetSRID(ST_MakePoint(10.000, 10.000),4326), 'surveyed'),
       ('pt-far', 'station','far', 'archive', ST_SetSRID(ST_MakePoint(10.500, 10.000),4326), 'surveyed');
SELECT test.eq('PostGIS distance filter in metres (geography): only the point ~55 km away is outside 10 km',
  (SELECT count(*)::int FROM core.entities WHERE geom IS NOT NULL AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(10.001,10.000),4326)::geography, 10000)), 1);

-- Datasets: publisher vs producer; archive has no heartbeat requirement.
SELECT test.raises('a static archive cannot declare a live cadence',
  $$INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, expected_cadence_seconds) SELECT 'bad-arch','x',org_id,'archive','static_archive',60 FROM core.organizations LIMIT 1$$, '23514');
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, producer_org_id, data_mode, update_mode)
SELECT 'arch-1', 'archive', p.org_id, q.org_id, 'archive', 'static_archive' FROM core.organizations p, core.organizations q WHERE p.org_key='cat-pub' AND q.org_key='cat-prod';
INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode, expected_cadence_seconds)
SELECT 'sched-1', 'scheduled sensor', org_id, 'live', 'scheduled', 900 FROM core.organizations WHERE org_key='cat-pub';
SELECT test.raises('dataset keys are validated', $$INSERT INTO core.datasets(dataset_key, title, publisher_org_id, data_mode, update_mode) SELECT 'Bad Key!', 'x', org_id, 'live', 'manual' FROM core.organizations LIMIT 1$$, '23514');

-- Data assets: an inventory entry is not a measurement.
SELECT test.raises('"downloaded" needs a stored object and a locally verified checksum',
  $$INSERT INTO core.data_assets(asset_key, dataset_id, original_location, availability_status) SELECT 'dl', dataset_id, 'https://x/y', 'downloaded' FROM core.datasets WHERE dataset_key='arch-1'$$, '23514');
SELECT test.raises('a team-reported checksum cannot back a "downloaded" status',
  $$INSERT INTO core.data_assets(asset_key, dataset_id, original_location, availability_status, sha256, checksum_basis, downloaded_at)
    SELECT 'dl2', dataset_id, 'https://x/y', 'downloaded', repeat('a',64), 'team_reported', now() FROM core.datasets WHERE dataset_key='arch-1'$$, '23514');
SELECT test.raises('a checksum must state its basis',
  $$INSERT INTO core.data_assets(asset_key, dataset_id, original_location, sha256) SELECT 'nb', dataset_id, 'https://x/y', repeat('a',64) FROM core.datasets WHERE dataset_key='arch-1'$$, '23514');
INSERT INTO core.data_assets(asset_key, dataset_id, original_location, sha256, checksum_basis)
SELECT 'listed', dataset_id, 'https://x/y', repeat('a',64), 'team_reported' FROM core.datasets WHERE dataset_key='arch-1';
INSERT INTO raw.objects(dataset_id, sha256, byte_size, storage_uri)
SELECT dataset_id, repeat('a',64), 5, 'objects/aa/aaaa' FROM core.datasets WHERE dataset_key='arch-1';
INSERT INTO core.data_assets(asset_key, dataset_id, original_location, availability_status, raw_object_id, sha256, checksum_basis, downloaded_at)
SELECT 'got', d.dataset_id, 'https://x/z', 'downloaded', o.object_id, repeat('a',64), 'verified_local', now() FROM core.datasets d JOIN raw.objects o USING (dataset_id) WHERE d.dataset_key='arch-1';
SELECT test.eq('listed vs downloaded assets coexist with honest status', (SELECT count(*)::int FROM core.data_assets WHERE availability_status = 'listed_only'), 1);
SELECT test.raises('a record cannot cite an asset of another dataset',
  $$INSERT INTO core.records(dataset_id, data_asset_id, logical_record_key, version_key, record_kind, data_mode, observed_time_quality, payload, content_sha256, normalization_version)
    SELECT d.dataset_id, a.data_asset_id, 'x', 'v1', 'measurement', 'live', 'unknown', '{}', repeat('a',64), 'n'
    FROM core.datasets d, core.data_assets a WHERE d.dataset_key='sched-1' AND a.asset_key='got'$$, '23514');

-- Quarantine keeps unusable input with a short, sanitized reason.
SELECT test.raises('quarantine excerpts are bounded',
  $$INSERT INTO raw.quarantine(dataset_id, reason_code, excerpt) SELECT dataset_id, 'bad_time', repeat('x', 600) FROM core.datasets LIMIT 1$$, '23514');
INSERT INTO raw.quarantine(dataset_id, reason_code, locator, excerpt) SELECT dataset_id, 'time_unparseable', 'line 42', '2011-13-45 ??' FROM core.datasets WHERE dataset_key='arch-1';
SELECT test.eq('A09 an unusable record is quarantined with a reason', (SELECT reason_code FROM raw.quarantine), 'time_unparseable');

-- Source health separates collector success from observation freshness (A08) and gap from failure.
SELECT test.eq('static archives need no heartbeat', (SELECT health FROM raw.source_health WHERE dataset_key = 'arch-1'), 'static_archive_no_heartbeat');
SELECT test.eq('a scheduled source never collected is reported as such', (SELECT health FROM raw.source_health WHERE dataset_key = 'sched-1'), 'never_collected');
INSERT INTO raw.collection_events(dataset_id, attempt_started_at, attempt_finished_at, outcome, http_status, bytes_received, record_count, latest_observation_at)
SELECT dataset_id, '2026-10-14T05:59:00Z', '2026-10-14T05:59:02Z', 'success', 200, 4096, 10, '2026-10-14T03:00:00Z' FROM core.datasets WHERE dataset_key='sched-1';
SELECT test.eq('A08 fetch succeeded (HTTP 200) but the newest observation is 3 h old on a 15-min stream',
  (SELECT health FROM raw.source_health WHERE dataset_key = 'sched-1'), 'collector_ok_but_observations_stale');
INSERT INTO raw.collection_events(dataset_id, attempt_started_at, attempt_finished_at, outcome, http_status, bytes_received, record_count, latest_observation_at)
SELECT dataset_id, '2026-10-14T05:59:30Z', '2026-10-14T05:59:31Z', 'success', 200, 4096, 10, '2026-10-14T05:55:00Z' FROM core.datasets WHERE dataset_key='sched-1';
SELECT test.eq('fresh observations make the stream healthy', (SELECT health FROM raw.source_health WHERE dataset_key = 'sched-1'), 'ok');
INSERT INTO raw.collection_events(dataset_id, attempt_started_at, outcome, http_status, error_class, error_detail)
SELECT dataset_id, '2026-10-14T05:59:50Z', 'timeout', NULL, 'ReadTimeout', 'upstream did not answer within 30 s' FROM core.datasets WHERE dataset_key='sched-1';
SELECT test.eq('a failing collector is distinguished from a quiet source', (SELECT health FROM raw.source_health WHERE dataset_key = 'sched-1'), 'collector_failing');
SELECT test.raises('collection events are append-only', $$DELETE FROM raw.collection_events$$, '23000');
SELECT test.raises('error details are length-bounded (no raw dumps)',
  $$INSERT INTO raw.collection_events(dataset_id, attempt_started_at, outcome, error_detail) SELECT dataset_id, now(), 'http_error', repeat('x', 2000) FROM core.datasets LIMIT 1$$, '23514');

-- Incidents: cascading hazards are linked, not merged.
INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode) VALUES ('quake', 'quake', 'earthquake', 'archive'), ('wave', 'wave', 'tsunami', 'archive');
INSERT INTO core.incident_relations(parent_incident_id, child_incident_id, relation_type)
SELECT p.incident_id, c.incident_id, 'triggered' FROM core.incidents p, core.incidents c WHERE p.incident_key='quake' AND c.incident_key='wave';
SELECT test.raises('an incident cannot trigger itself',
  $$INSERT INTO core.incident_relations(parent_incident_id, child_incident_id, relation_type) SELECT incident_id, incident_id, 'related' FROM core.incidents LIMIT 1$$, '23514');
SELECT test.raises('incident end cannot precede start',
  $$INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, started_at, ended_at) VALUES ('bad-inc','x','x','archive','2020-01-02','2020-01-01')$$, '23514');

ROLLBACK;
