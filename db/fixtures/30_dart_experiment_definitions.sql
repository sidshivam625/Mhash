-- Experiment DEFINITIONS only (targets + features). No model has been run; no forecast values exist.
-- First defensible target: a future station measurement. Not report truth, not coastal danger, not evacuation advice.

INSERT INTO ml.target_definitions(target_key, version, kind, variable_key, unit_key, horizon_seconds, loss_family, label_requirement, description)
VALUES
 ('dart_wch_forecast_h900',  1, 'measurement_forecast', 'water_column_height', 'm',  900, 'huber',
  'Actual later water-column measurement at target_at with explicit time matching; missing targets are masked, never interpolated into truth',
  'Initial experiment horizon 15 min (configuration, not an operational guarantee)'),
 ('dart_wch_forecast_h1800', 1, 'measurement_forecast', 'water_column_height', 'm', 1800, 'huber',
  'Same as h900',
  'Initial experiment horizon 30 min')
ON CONFLICT (target_key, version) DO NOTHING;

INSERT INTO ml.feature_definitions(feature_key, version, variable_key, depends_on_variables, unit_key, transformation, causal_policy, resample_rule, lookback_seconds, missingness_policy, description)
VALUES
 ('wch_last_value', 1, 'water_column_height', '{}', 'm', '{"op":"last_value"}',                'causal', NULL,       3600, 'mask_and_age', 'Persistence baseline input'),
 ('wch_diff_1',     1, 'water_column_height', '{}', 'm', '{"op":"diff","lag_steps":1}',        'causal', '60s_bins', 3600, 'mask_and_age', 'Past-only first difference'),
 ('wch_roll_slope', 1, 'water_column_height', '{}', 'm', '{"op":"rolling_slope","window_s":900}','causal','60s_bins', 3600, 'mask_and_age', 'Past-only local trend')
ON CONFLICT (feature_key, version) DO NOTHING;
