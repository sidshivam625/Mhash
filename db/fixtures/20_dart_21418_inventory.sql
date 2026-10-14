-- REAL-DATA REGISTRATION ONLY (no measurements). Registers the first temporal candidate so the catalog,
-- entity, alias and experiment definitions exist; the 5,025 measurement rows are NOT loaded here.
--
-- The data asset stays 'listed_only' with a TEAM-REPORTED checksum until someone downloads the file,
-- recomputes the SHA256 locally and stores the raw object (then it may become 'downloaded'/'parsed').
-- Source: https://www.ngdc.noaa.gov/hazard/data/DART/20110311_honshu/dart21418_20110301to20110320_meter.txt
-- Station coordinates were not supplied in the handoff, so the entity geometry is left NULL (never guessed).

INSERT INTO core.organizations(org_key, name, kind, authority_class, url, notes) VALUES
  ('noaa-ngdc', 'NOAA National Centers for Environmental Information (NGDC archive)', 'agency', 'unassessed', 'https://www.ngdc.noaa.gov/hazard/', 'Publisher of the archive file'),
  ('noaa-dart', 'NOAA DART program (upstream producer; confirm operator)', 'agency', 'unassessed', NULL, 'Upstream sensor producer - confirm exact operating organisation before relying on this')
ON CONFLICT (org_key) DO NOTHING;

INSERT INTO core.incidents(incident_key, name, hazard_type, data_mode, visibility, description) VALUES
  ('tohoku-2011-earthquake', 'Tohoku 2011 earthquake', 'earthquake', 'archive', 'public', 'Occurrence/revision times to be filled from a versioned catalogue; not assumed here'),
  ('tohoku-2011-tsunami',   'Tohoku 2011 tsunami',     'tsunami',    'archive', 'public', 'Cascading hazard: a separate incident linked to the earthquake')
ON CONFLICT (incident_key) DO NOTHING;

INSERT INTO core.incident_relations(parent_incident_id, child_incident_id, relation_type, evidence)
SELECT p.incident_id, c.incident_id, 'triggered', 'Cascading hazard (earthquake -> tsunami)'
FROM core.incidents p, core.incidents c
WHERE p.incident_key = 'tohoku-2011-earthquake' AND c.incident_key = 'tohoku-2011-tsunami'
ON CONFLICT DO NOTHING;

INSERT INTO core.datasets(dataset_key, title, publisher_org_id, producer_org_id, source_url, license_terms, data_mode,
                          update_mode, expected_cadence_seconds, timestamp_semantics, geographic_scope, historical_availability, notes)
SELECT 'noaa-dart-21418-20110301-20110320', 'DART station 21418 water-column measurements, 1-20 March 2011 (meters)',
       pub.org_id, prod.org_id,
       'https://www.ngdc.noaa.gov/hazard/data/DART/20110311_honshu/dart21418_20110301to20110320_meter.txt',
       'Check NOAA data-use terms before redistribution', 'archive', 'static_archive', NULL,
       'Calendar/time fields per NOAA page; NO per-observation publication or receipt time in this file. Irregular 15-900 s sampling (research check).',
       'Pacific deep-ocean station (coordinates not recorded here)',
       'Unknown: no historical availability times for individual observations',
       'Raw observations are causal_ok. The published fitted tide/residual used a fit extending past the event: retrospective_only. One extra source field is preserved unverified.'
FROM core.organizations pub, core.organizations prod
WHERE pub.org_key = 'noaa-ngdc' AND prod.org_key = 'noaa-dart'
ON CONFLICT (dataset_key) DO NOTHING;

INSERT INTO core.entities(entity_key, entity_type, name, data_mode, geom, geometry_basis, attributes) VALUES
  ('dart-station-21418', 'station', 'DART station 21418', 'archive', NULL, NULL, '{"coordinates":"not supplied in handoff"}')
ON CONFLICT (entity_key) DO NOTHING;

INSERT INTO core.entity_aliases(entity_id, namespace, alias, status, match_method)
SELECT entity_id, 'ndbc:station', '21418', 'confirmed', 'explicit_id' FROM core.entities WHERE entity_key = 'dart-station-21418'
ON CONFLICT DO NOTHING;

INSERT INTO core.entity_incidents(entity_id, incident_id)
SELECT e.entity_id, i.incident_id FROM core.entities e, core.incidents i
WHERE e.entity_key = 'dart-station-21418' AND i.incident_key IN ('tohoku-2011-earthquake','tohoku-2011-tsunami')
ON CONFLICT DO NOTHING;

-- Inventory entry: NOT a measurement. Checksum/size are what the research check reported; unverified locally.
INSERT INTO core.data_assets(asset_key, dataset_id, original_location, original_format, availability_status,
                             sha256, checksum_basis, byte_size, status_note)
SELECT 'dart-21418-meter-txt', dataset_id,
       'https://www.ngdc.noaa.gov/hazard/data/DART/20110311_honshu/dart21418_20110301to20110320_meter.txt',
       'whitespace text, 11 fields per row (research check)', 'listed_only',
       '137061048c0d92b459f9e4ce865193bddf063309841e1876070a63bf3a269333', 'team_reported', 376875,
       'Research check: 5,025 parseable rows, 2011-03-01T00:00Z to 2011-03-20T00:00Z. Re-verify after download.'
FROM core.datasets WHERE dataset_key = 'noaa-dart-21418-20110301-20110320'
ON CONFLICT (asset_key) DO NOTHING;
