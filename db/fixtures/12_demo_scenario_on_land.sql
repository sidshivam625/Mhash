-- Moves the fictional demo scenario onto real ground for databases seeded before 10_road_shelter_synthetic.sql was changed.
-- DATA ONLY: three geometries of rows this fixture owns. No schema change. Idempotent: a place already on land is left alone,
-- and only places still at the old open-ocean position (near 0 N, 0 E) are touched.
UPDATE core.entities e SET geom = v.geom
FROM (VALUES
  ('road-r12',      ST_SetSRID(ST_MakeLine(ST_MakePoint(91.700,26.200), ST_MakePoint(91.710,26.205)), 4326)),
  ('shelter-a',     ST_SetSRID(ST_MakePoint(91.712,26.207), 4326)),
  ('river-gauge-1', ST_SetSRID(ST_MakePoint(91.705,26.198), 4326))
) AS v(entity_key, geom)
WHERE e.entity_key = v.entity_key
  AND e.data_mode = 'synthetic' AND e.geometry_basis = 'prepared_demo_asset'
  AND e.geom IS NOT NULL AND ST_X(ST_Centroid(e.geom)) BETWEEN -1 AND 1 AND ST_Y(ST_Centroid(e.geom)) BETWEEN -1 AND 1;
