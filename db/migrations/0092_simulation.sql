-- module: sim
-- requires: trust
--
-- Support for the synthetic-world generator (sim/). Two parts:
--  1. Wildfire vocabulary in the shared registries (usable by real data too - the real WFIGS / ICS-209 /
--     DINS loaders will need the same variables).
--  2. sim.* : the generator's hidden GROUND TRUTH. It exists so we can measure how wrong the displayed
--     picture was at any moment. It is never evidence: no application role can read it, and nothing in
--     core/analysis may reference it.

INSERT INTO ref.units(unit_key, dimension, symbol, to_base_factor, to_base_offset)
VALUES ('acre', 'area', 'ac', 4046.8564224, 0)
ON CONFLICT (unit_key) DO NOTHING;

INSERT INTO ref.entity_types(entity_type, description)
VALUES ('evacuation_zone', 'Evacuation zone or sector')
ON CONFLICT (entity_type) DO NOTHING;

INSERT INTO ref.variables(variable_key, display_name, value_kind, dimension, canonical_unit, allowed_values,
                          valid_min, valid_max, causal_policy, hazard_domain, description)
VALUES
 ('fire_area_acres', 'Fire size (acres)', 'continuous', 'area', 'acre', NULL, 0, 10000000, 'causal_ok', 'wildfire',
  'Reported burned area. Different sources may report different values for the same time.'),
 ('containment_percent', 'Containment (%)', 'continuous', 'ratio', 'percent', NULL, 0, 100, 'causal_ok', 'wildfire',
  'Reported containment percentage'),
 ('evacuation_status', 'Evacuation status', 'categorical', NULL, NULL, ARRAY['none','warning','order','lifted'], NULL, NULL, 'causal_ok', NULL,
  'Evacuation status of a zone. A lifted order and an expired message are different facts.'),
 ('tsunami_warning_level', 'Tsunami warning level', 'categorical', NULL, NULL, ARRAY['none','advisory','warning','major_warning','cancelled'], NULL, NULL, 'causal_ok', 'tsunami',
  'Active official warning tier for a coastal area. Cancellation is a lifecycle fact and must be an explicit message.'),
 ('wave_height_m', 'Observed wave height (m)', 'continuous', 'length', 'm', NULL, 0, 60, 'causal_ok', 'tsunami',
  'Tide-gauge or coastal wave height observation'),
 ('flood_warning_level', 'Flood warning level', 'categorical', NULL, NULL, ARRAY['none','watch','warning','severe','cleared'], NULL, NULL, 'causal_ok', 'flood',
  'Official flood warning tier at a river gauge or reach')
ON CONFLICT (variable_key) DO NOTHING;

-- Illustrative thresholds, each labelled as a product rule (not calibrated). Hazards age differently:
-- a tsunami warning is stale in minutes, a flood gauge in hours, a wildfire perimeter in half a day.
INSERT INTO analysis.freshness_rules(variable_key, entity_type, max_age_seconds, threshold_basis, rule_version, notes)
SELECT v, t, s, 'product_rule', 'sim-demo-v1', 'Illustrative demo threshold, not calibrated'
FROM (VALUES
  ('fire_area_acres','hazard_event',21600), ('containment_percent','hazard_event',43200),
  ('evacuation_status','evacuation_zone',1800), ('tsunami_warning_level','evacuation_zone',900),
  ('wave_height_m','station',3600), ('gauge_height','station',5400), ('river_trend','station',3600),
  ('flood_warning_level','station',7200), ('accessibility','road',1200),
  ('capacity_remaining','shelter',600), ('operational_status','shelter',1200)) x(v, t, s)
WHERE NOT EXISTS (SELECT 1 FROM analysis.freshness_rules WHERE rule_version = 'sim-demo-v1');

CREATE SCHEMA sim;
COMMENT ON SCHEMA sim IS 'Simulator ground truth. Owner-only by design; never evidence, never readable by application roles.';

CREATE TABLE sim.runs (
  run_key        ops.key_text PRIMARY KEY,
  scenario       text NOT NULL,
  seed           bigint NOT NULL,
  params         jsonb NOT NULL,
  incident_id    bigint NOT NULL REFERENCES core.incidents,
  timeline_start timestamptz NOT NULL,
  timeline_end   timestamptz NOT NULL,
  summary        jsonb NOT NULL DEFAULT '{}',
  generated_at   timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE sim.truth (
  run_key      ops.key_text NOT NULL REFERENCES sim.runs,
  entity_key   ops.key_text NOT NULL,
  variable_key text NOT NULL REFERENCES ref.variables,
  valid_from   timestamptz NOT NULL,
  valid_to     timestamptz NOT NULL,
  value_text   text,
  value_num    double precision,
  PRIMARY KEY (run_key, entity_key, variable_key, valid_from),
  CHECK (valid_to > valid_from),
  CHECK (num_nonnulls(value_text, value_num) = 1)
);
COMMENT ON TABLE sim.truth IS 'What was actually true in the simulated world, as run-length segments. Used only to score the displayed picture.';
CALL ops.make_append_only('sim.runs');
CALL ops.make_append_only('sim.truth');
