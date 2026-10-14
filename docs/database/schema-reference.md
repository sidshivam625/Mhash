# Schema reference (generated)

Generated from the live database catalog by `db/scripts/schema_reference.sql`. Do not edit by hand: change a migration and regenerate.
Meaning, invariants and usage rules live in [README.md](README.md) and [usage-guide.md](usage-guide.md).


## Tables and views

### `analysis.assessment_decisions` 

| column | type | required | default |
|---|---|---|---|
| `assessment_id` | bigint | yes |  |
| `decision_entity_id` | bigint | yes |  |

### `analysis.assessment_evidence` 

| column | type | required | default |
|---|---|---|---|
| `assessment_id` | bigint | yes |  |
| `claim_id` | bigint | yes |  |
| `role` | text | yes |  |

### `analysis.assessment_predictions` 

| column | type | required | default |
|---|---|---|---|
| `assessment_id` | bigint | yes |  |
| `prediction_id` | bigint | yes |  |
| `role` | text | yes | `'context'::text` |

### `analysis.assessment_versions` 
> Versioned assessments. Never overwrite evidence; probability only when calibrated.

| column | type | required | default |
|---|---|---|---|
| `assessment_id` | bigint | yes |  |
| `entity_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `run_mode` | text | yes |  |
| `knowledge_basis` | text | yes |  |
| `evaluated_at` | timestamp with time zone | yes |  |
| `evidence_cutoff` | timestamp with time zone | yes |  |
| `rule_version` | text | yes |  |
| `model_version` | text |  |  |
| `input_hash` | ops.sha256_hex | yes |  |
| `flags` | text[] | yes | `'{}'::text[]` |
| `reason_codes` | text[] | yes | `'{}'::text[]` |
| `latest_received_claim_id` | bigint |  |  |
| `latest_accepted_claim_id` | bigint |  |  |
| `observation_age_seconds` | double precision |  |  |
| `delivery_delay_seconds` | double precision |  |  |
| `independent_origin_count` | integer |  |  |
| `uncertainty` | jsonb | yes | `'{}'::jsonb` |
| `probability_current_state` | double precision |  |  |
| `calibration_status` | text | yes | `'not_applicable_rule_assessment'::text` |
| `supersedes_assessment_id` | bigint |  |  |
| `generated_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.claim_review_state` (view)

| column | type | required | default |
|---|---|---|---|
| `claim_id` | bigint |  |  |
| `review_state` | text |  |  |

### `analysis.claims` 
> One assertion per (entity, property, scope) from a record. Append-only; review state is derived (analysis.claim_review_state).

| column | type | required | default |
|---|---|---|---|
| `claim_id` | bigint | yes |  |
| `record_id` | bigint | yes |  |
| `entity_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `claim_kind` | text | yes |  |
| `scope_key` | text | yes | `''::text` |
| `qualifiers` | jsonb | yes | `'{}'::jsonb` |
| `value_num` | double precision |  |  |
| `value_text` | text |  |  |
| `unit_key` | text |  |  |
| `observed_start` | timestamp with time zone |  |  |
| `observed_end` | timestamp with time zone |  |  |
| `observed_time_quality` | text |  |  |
| `valid_from` | timestamp with time zone |  |  |
| `valid_to` | timestamp with time zone |  |  |
| `declared_origin_key` | text |  |  |
| `verified_origin_id` | bigint |  |  |
| `data_mode` | text |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.comparisons` 
> Comparability is decided before disagreement is flagged: same entity/property/scope/units/applicable time. "Open" and "full" are compatible.

| column | type | required | default |
|---|---|---|---|
| `comparison_id` | bigint | yes |  |
| `claim_a_id` | bigint | yes |  |
| `claim_b_id` | bigint | yes |  |
| `classification` | text | yes |  |
| `reason` | text | yes |  |
| `rule_version` | text | yes |  |
| `computed_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.coverage_inventories` 

| column | type | required | default |
|---|---|---|---|
| `inventory_id` | bigint | yes |  |
| `inventory_key` | ops.key_text | yes |  |
| `incident_id` | bigint |  |  |
| `layer` | text | yes |  |
| `description` | text |  |  |
| `version` | integer | yes | `1` |

### `analysis.freshness_rules` 

| column | type | required | default |
|---|---|---|---|
| `rule_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `entity_type` | text |  |  |
| `max_age_seconds` | integer | yes |  |
| `threshold_basis` | text | yes |  |
| `rule_version` | text | yes |  |
| `notes` | text |  |  |

### `analysis.inventory_members` 

| column | type | required | default |
|---|---|---|---|
| `inventory_id` | bigint | yes |  |
| `entity_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `weight` | double precision | yes | `1` |
| `criticality` | text | yes | `'normal'::text` |

### `analysis.nodes` 

| column | type | required | default |
|---|---|---|---|
| `node_id` | bigint | yes |  |
| `node_kind` | text | yes |  |
| `entity_id` | bigint |  |  |
| `claim_id` | bigint |  |  |
| `record_id` | bigint |  |  |
| `dataset_id` | bigint |  |  |
| `task_id` | bigint |  |  |

### `analysis.origins` 
> Units of INDEPENDENCE. Copies of one upstream observation share an origin; only server-verified origins count as independent.

| column | type | required | default |
|---|---|---|---|
| `origin_id` | bigint | yes |  |
| `origin_key` | ops.key_text | yes |  |
| `description` | text |  |  |
| `verified` | boolean | yes | `false` |
| `verification_method` | text |  |  |
| `verified_by` | bigint |  |  |
| `verified_at` | timestamp with time zone |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.relations` 
> Typed graph edges (provenance / evidential / domain / learned / workflow) with applicable and knowledge time. Traverse with analysis.neighborhood().

| column | type | required | default |
|---|---|---|---|
| `relation_id` | bigint | yes |  |
| `from_node_id` | bigint | yes |  |
| `to_node_id` | bigint | yes |  |
| `relation_type` | text | yes |  |
| `applicable_from` | timestamp with time zone |  |  |
| `applicable_to` | timestamp with time zone |  |  |
| `known_from` | timestamp with time zone | yes | `ops.server_now()` |
| `known_to` | timestamp with time zone |  |  |
| `method` | text | yes |  |
| `evidence` | jsonb | yes | `'{}'::jsonb` |
| `quality_status` | text | yes | `'unreviewed'::text` |
| `reviewed_by` | bigint |  |  |
| `confidence` | double precision |  |  |
| `rule_version` | text |  |  |
| `created_by` | bigint |  |  |

### `analysis.review_events` 

| column | type | required | default |
|---|---|---|---|
| `review_id` | bigint | yes |  |
| `reviewer_id` | bigint | yes |  |
| `decision` | text | yes |  |
| `claim_id` | bigint |  |  |
| `task_id` | bigint |  |  |
| `alias_id` | bigint |  |  |
| `rationale` | text | yes |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.review_evidence` 

| column | type | required | default |
|---|---|---|---|
| `review_id` | bigint | yes |  |
| `claim_id` | bigint | yes |  |

### `analysis.source_profiles` 
> Authority, competence, method and delay are kept apart. Reliability is updated only from temporally aligned adjudicated outcomes (ml.labels), never from unreviewed feedback.

| column | type | required | default |
|---|---|---|---|
| `profile_id` | bigint | yes |  |
| `org_id` | bigint | yes |  |
| `dataset_id` | bigint |  |  |
| `variable_key` | text |  |  |
| `authority_class` | text |  |  |
| `competence_note` | text |  |  |
| `measurement_method` | text |  |  |
| `typical_delay_seconds` | integer |  |  |
| `basis` | text | yes |  |
| `reviewed_by` | bigint |  |  |
| `recorded_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.task_decisions` 

| column | type | required | default |
|---|---|---|---|
| `task_id` | bigint | yes |  |
| `decision_entity_id` | bigint | yes |  |

### `analysis.task_resolutions` 

| column | type | required | default |
|---|---|---|---|
| `task_id` | bigint | yes |  |
| `review_id` | bigint | yes |  |
| `resolution_kind` | text | yes |  |
| `resolved_at` | timestamp with time zone | yes | `ops.server_now()` |

### `analysis.verification_tasks` 
> Reviewable verification tasks. Deduplicated by dedupe_key; resolved only through a recorded review resolution.

| column | type | required | default |
|---|---|---|---|
| `task_id` | bigint | yes |  |
| `task_key` | ops.key_text | yes |  |
| `dedupe_key` | text | yes |  |
| `entity_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `run_mode` | text | yes |  |
| `required_observation` | text | yes |  |
| `reason_codes` | text[] | yes | `'{}'::text[]` |
| `priority_policy` | text | yes |  |
| `priority_rank` | integer |  |  |
| `priority_factors` | jsonb | yes | `'{}'::jsonb` |
| `status` | text | yes | `'proposed'::text` |
| `assigned_role` | text |  |  |
| `assigned_actor_id` | bigint |  |  |
| `created_from_assessment_id` | bigint |  |  |
| `desired_observation_after` | timestamp with time zone |  |  |
| `due_at` | timestamp with time zone |  |  |
| `expected_result_delay_seconds` | integer |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |
| `updated_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.data_assets` 
> Files/series a dataset publishes. listed_only until bytes are stored with a locally verified checksum.

| column | type | required | default |
|---|---|---|---|
| `data_asset_id` | bigint | yes |  |
| `asset_key` | ops.key_text | yes |  |
| `dataset_id` | bigint | yes |  |
| `original_location` | text | yes |  |
| `original_format` | text |  |  |
| `original_crs` | text |  |  |
| `availability_status` | text | yes | `'listed_only'::text` |
| `raw_object_id` | bigint |  |  |
| `sha256` | ops.sha256_hex |  |  |
| `checksum_basis` | text |  |  |
| `byte_size` | bigint |  |  |
| `downloaded_at` | timestamp with time zone |  |  |
| `status_note` | text |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.datasets` 
> Catalog of data sources: publisher vs upstream producer, update mode, review policy, data_mode.

| column | type | required | default |
|---|---|---|---|
| `dataset_id` | bigint | yes |  |
| `dataset_key` | ops.key_text | yes |  |
| `title` | text | yes |  |
| `publisher_org_id` | bigint | yes |  |
| `producer_org_id` | bigint |  |  |
| `source_url` | text |  |  |
| `license_terms` | text |  |  |
| `access_terms` | text |  |  |
| `data_mode` | text | yes |  |
| `update_mode` | text | yes |  |
| `expected_cadence_seconds` | integer |  |  |
| `known_latency_seconds` | integer |  |  |
| `timestamp_semantics` | text |  |  |
| `geographic_scope` | text |  |  |
| `historical_availability` | text |  |  |
| `requires_review` | boolean | yes | `false` |
| `fallback_fixture` | text |  |  |
| `notes` | text |  |  |
| `active` | boolean | yes | `true` |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.entities` 
> Operational objects (stations, roads, shelters, decisions, events). NOT files - files are core.data_assets.

| column | type | required | default |
|---|---|---|---|
| `entity_id` | bigint | yes |  |
| `entity_key` | ops.key_text | yes |  |
| `entity_type` | text | yes |  |
| `name` | text | yes |  |
| `data_mode` | text | yes |  |
| `geom` | geometry(Geometry,4326) |  |  |
| `geometry_basis` | text |  |  |
| `attributes` | jsonb | yes | `'{}'::jsonb` |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.entity_aliases` 

| column | type | required | default |
|---|---|---|---|
| `alias_id` | bigint | yes |  |
| `entity_id` | bigint | yes |  |
| `namespace` | text | yes |  |
| `alias` | text | yes |  |
| `status` | text | yes | `'candidate'::text` |
| `match_method` | text | yes |  |
| `match_score` | double precision |  |  |
| `evidence` | jsonb | yes | `'{}'::jsonb` |
| `reviewed_by` | bigint |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.entity_incidents` 

| column | type | required | default |
|---|---|---|---|
| `entity_id` | bigint | yes |  |
| `incident_id` | bigint | yes |  |
| `role` | text | yes | `'involved'::text` |

### `core.incident_relations` 

| column | type | required | default |
|---|---|---|---|
| `parent_incident_id` | bigint | yes |  |
| `child_incident_id` | bigint | yes |  |
| `relation_type` | text | yes |  |
| `evidence` | text |  |  |

### `core.incidents` 

| column | type | required | default |
|---|---|---|---|
| `incident_id` | bigint | yes |  |
| `incident_key` | ops.key_text | yes |  |
| `name` | text | yes |  |
| `hazard_type` | text | yes |  |
| `status` | text | yes | `'active'::text` |
| `data_mode` | text | yes |  |
| `visibility` | text | yes | `'restricted'::text` |
| `started_at` | timestamp with time zone |  |  |
| `ended_at` | timestamp with time zone |  |  |
| `description` | text |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.organizations` 

| column | type | required | default |
|---|---|---|---|
| `org_id` | bigint | yes |  |
| `org_key` | ops.key_text | yes |  |
| `name` | text | yes |  |
| `kind` | text | yes |  |
| `authority_class` | text | yes | `'unassessed'::text` |
| `url` | text |  |  |
| `notes` | text |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `core.record_incidents` 

| column | type | required | default |
|---|---|---|---|
| `record_id` | bigint | yes |  |
| `incident_id` | bigint | yes |  |
| `method` | text | yes | `'explicit'::text` |

### `core.record_knowledge` (view)
> One row per (record, basis) where that basis is defined. A record with no available_at is simply never known under historical_availability.

| column | type | required | default |
|---|---|---|---|
| `record_id` | bigint |  |  |
| `knowledge_basis` | text |  |  |
| `knowledge_at` | timestamp with time zone |  |  |

### `core.record_links` 
> Record-level supersedes / derived_from / duplicate / supports / potential_conflict / cancels / corrects links with method and knowledge time.

| column | type | required | default |
|---|---|---|---|
| `link_id` | bigint | yes |  |
| `from_record_id` | bigint | yes |  |
| `to_record_id` | bigint | yes |  |
| `link_type` | text | yes |  |
| `method` | text | yes |  |
| `evidence` | jsonb | yes | `'{}'::jsonb` |
| `verified` | boolean | yes | `false` |
| `known_from` | timestamp with time zone | yes | `ops.server_now()` |
| `known_to` | timestamp with time zone |  |  |
| `created_by` | bigint |  |  |

### `core.record_values` 
> Typed values of a record (variable, value, unit, datum, aggregation, quality). Append-only; normalization_version is not part of source identity.

| column | type | required | default |
|---|---|---|---|
| `value_id` | bigint | yes |  |
| `record_id` | bigint | yes |  |
| `variable_key` | text | yes |  |
| `component` | text | yes | `''::text` |
| `value_num` | double precision |  |  |
| `value_text` | text |  |  |
| `unit_key` | text |  |  |
| `reference_datum` | text |  |  |
| `aggregation` | text | yes | `'instantaneous'::text` |
| `aggregation_seconds` | integer |  |  |
| `quality_code` | text |  |  |
| `quality_flags` | text[] | yes | `'{}'::text[]` |
| `original_value_text` | text |  |  |
| `original_unit` | text |  |  |
| `normalization_version` | text | yes |  |

### `core.records` 
> Immutable versioned source records. Append-only. Identity = (dataset, logical_record_key, version_key). ingested_at is server-assigned.

| column | type | required | default |
|---|---|---|---|
| `record_id` | bigint | yes |  |
| `dataset_id` | bigint | yes |  |
| `data_asset_id` | bigint |  |  |
| `raw_object_id` | bigint |  |  |
| `entity_id` | bigint |  |  |
| `logical_record_key` | text | yes |  |
| `version_key` | text | yes |  |
| `record_kind` | text | yes |  |
| `data_mode` | text | yes |  |
| `lifecycle_action` | text |  |  |
| `observed_start` | timestamp with time zone |  |  |
| `observed_end` | timestamp with time zone |  |  |
| `observed_time_quality` | text | yes |  |
| `issued_at` | timestamp with time zone |  |  |
| `source_updated_at` | timestamp with time zone |  |  |
| `available_at` | timestamp with time zone |  |  |
| `available_at_basis` | text |  |  |
| `ingested_at` | timestamp with time zone | yes | `ops.server_now()` |
| `scenario_received_at` | timestamp with time zone |  |  |
| `valid_from` | timestamp with time zone |  |  |
| `valid_to` | timestamp with time zone |  |  |
| `expires_at` | timestamp with time zone |  |  |
| `original_time_text` | text |  |  |
| `original_tz` | text |  |  |
| `time_precision` | text |  |  |
| `payload` | jsonb | yes |  |
| `content_sha256` | ops.sha256_hex | yes |  |
| `quality_flags` | text[] | yes | `'{}'::text[]` |
| `normalization_version` | text | yes |  |
| `submitted_by` | bigint |  |  |

### `ml.feature_definitions` 

| column | type | required | default |
|---|---|---|---|
| `feature_id` | bigint | yes |  |
| `feature_key` | ops.key_text | yes |  |
| `version` | integer | yes | `1` |
| `variable_key` | text | yes |  |
| `depends_on_variables` | text[] | yes | `'{}'::text[]` |
| `unit_key` | text |  |  |
| `transformation` | jsonb | yes |  |
| `causal_policy` | text | yes |  |
| `resample_rule` | text |  |  |
| `lookback_seconds` | integer |  |  |
| `missingness_policy` | text | yes | `'mask_and_age'::text` |
| `description` | text |  |  |

### `ml.feature_snapshots` 
> Time-safe model input sets. Sealed snapshots are immutable; arrays/tensors live in files referenced by file_uri.

| column | type | required | default |
|---|---|---|---|
| `snapshot_id` | bigint | yes |  |
| `snapshot_key` | ops.key_text | yes |  |
| `run_mode` | text | yes |  |
| `knowledge_basis` | text | yes |  |
| `causal_only` | boolean | yes | `true` |
| `input_cutoff` | timestamp with time zone | yes |  |
| `mapping_version` | text | yes |  |
| `bin_rule` | text |  |  |
| `axes` | jsonb | yes | `'{}'::jsonb` |
| `index_maps` | jsonb | yes | `'{}'::jsonb` |
| `file_uri` | text |  |  |
| `file_sha256` | ops.sha256_hex |  |  |
| `input_set_sha256` | ops.sha256_hex |  |  |
| `input_count` | integer |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |
| `sealed_at` | timestamp with time zone |  |  |

### `ml.label_claims` 

| column | type | required | default |
|---|---|---|---|
| `label_id` | bigint | yes |  |
| `claim_id` | bigint | yes |  |

### `ml.labels` 
> Ground truth with label_known_at under a knowledge basis. Predictions are never labels.

| column | type | required | default |
|---|---|---|---|
| `label_id` | bigint | yes |  |
| `target_id` | bigint | yes |  |
| `entity_id` | bigint | yes |  |
| `target_time` | timestamp with time zone | yes |  |
| `value_num` | double precision |  |  |
| `value_text` | text |  |  |
| `lower_bound` | double precision |  |  |
| `upper_bound` | double precision |  |  |
| `label_origin` | text | yes |  |
| `source_value_id` | bigint |  |  |
| `knowledge_basis` | text | yes |  |
| `label_known_at` | timestamp with time zone | yes |  |
| `adjudication_note` | text |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `ml.model_metrics` 

| column | type | required | default |
|---|---|---|---|
| `metric_id` | bigint | yes |  |
| `run_id` | bigint | yes |  |
| `metric_key` | text | yes |  |
| `horizon_seconds` | integer | yes | `0` |
| `split` | text | yes |  |
| `regime` | text | yes | `'all'::text` |
| `value` | double precision | yes |  |
| `n` | integer | yes |  |
| `baseline_run_id` | bigint |  |  |
| `note` | text |  |  |

### `ml.model_runs` 
> One row per finished run (including failed/unavailable). Append-only history.

| column | type | required | default |
|---|---|---|---|
| `run_id` | bigint | yes |  |
| `run_key` | ops.key_text | yes |  |
| `model_family` | text | yes |  |
| `model_version` | text | yes |  |
| `target_id` | bigint | yes |  |
| `snapshot_id` | bigint |  |  |
| `run_mode` | text | yes |  |
| `knowledge_basis` | text | yes |  |
| `status` | text | yes | `'not_run'::text` |
| `seed` | integer |  |  |
| `training_cutoff` | timestamp with time zone |  |  |
| `calibration_cutoff` | timestamp with time zone |  |  |
| `label_known_cutoff` | timestamp with time zone |  |  |
| `split_train_end` | timestamp with time zone |  |  |
| `split_val_start` | timestamp with time zone |  |  |
| `split_val_end` | timestamp with time zone |  |  |
| `split_test_start` | timestamp with time zone |  |  |
| `max_target_horizon_seconds` | integer |  |  |
| `hyperparameters` | jsonb | yes | `'{}'::jsonb` |
| `fit_dependencies` | jsonb | yes | `'{}'::jsonb` |
| `code_version` | text |  |  |
| `artefact_uri` | text |  |  |
| `artefact_sha256` | ops.sha256_hex |  |  |
| `baseline_run_id` | bigint |  |  |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |
| `started_at` | timestamp with time zone |  |  |
| `finished_at` | timestamp with time zone |  |  |
| `failure_reason` | text |  |  |

### `ml.predictions` 
> Model output with forecast_origin_at distinct from generated_at. Never observations; no value unless a model succeeded.

| column | type | required | default |
|---|---|---|---|
| `prediction_id` | bigint | yes |  |
| `run_id` | bigint |  |  |
| `entity_id` | bigint | yes |  |
| `incident_id` | bigint |  |  |
| `variable_key` | text | yes |  |
| `unit_key` | text |  |  |
| `snapshot_id` | bigint |  |  |
| `run_mode` | text | yes |  |
| `knowledge_basis` | text | yes |  |
| `forecast_origin_at` | timestamp with time zone | yes |  |
| `input_cutoff` | timestamp with time zone | yes |  |
| `target_at` | timestamp with time zone | yes |  |
| `horizon_seconds` | integer | yes |  |
| `generated_at` | timestamp with time zone | yes | `ops.server_now()` |
| `model_status` | text | yes |  |
| `point_prediction` | double precision |  |  |
| `lower_bound` | double precision |  |  |
| `upper_bound` | double precision |  |  |
| `interval_level` | double precision |  |  |
| `calibration_status` | text | yes | `'not_evaluated'::text` |
| `value_origin` | text | yes | `'model_prediction'::text` |

### `ml.snapshot_features` 

| column | type | required | default |
|---|---|---|---|
| `snapshot_id` | bigint | yes |  |
| `feature_id` | bigint | yes |  |

### `ml.snapshot_inputs` 

| column | type | required | default |
|---|---|---|---|
| `snapshot_id` | bigint | yes |  |
| `value_id` | bigint | yes |  |

### `ml.target_definitions` 
> A measurement forecast, claim consistency, endpoint consistency, persistence, source reliability and damage outcome are different targets with different labels.

| column | type | required | default |
|---|---|---|---|
| `target_id` | bigint | yes |  |
| `target_key` | ops.key_text | yes |  |
| `version` | integer | yes | `1` |
| `kind` | text | yes |  |
| `variable_key` | text |  |  |
| `unit_key` | text |  |  |
| `horizon_seconds` | integer |  |  |
| `tolerance` | double precision |  |  |
| `loss_family` | text | yes |  |
| `label_requirement` | text | yes |  |
| `description` | text |  |  |

### `ops.actors` 
> Attribution only. The authoritative identity/role comes from verified credentials in the API layer; a role stored here is never trusted from a client request.

| column | type | required | default |
|---|---|---|---|
| `actor_id` | bigint | yes |  |
| `actor_key` | ops.key_text | yes |  |
| `kind` | text | yes |  |
| `role_key` | text | yes |  |
| `display_name` | text |  |  |
| `active` | boolean | yes | `true` |
| `created_at` | timestamp with time zone | yes | `ops.server_now()` |

### `ops.audit_events` 

| column | type | required | default |
|---|---|---|---|
| `audit_id` | bigint | yes |  |
| `occurred_at` | timestamp with time zone | yes | `ops.server_now()` |
| `actor_id` | bigint |  |  |
| `action` | text | yes |  |
| `object_ref` | text |  |  |
| `outcome` | text | yes |  |
| `detail` | jsonb | yes | `'{}'::jsonb` |

### `ops.clock` 
> Injectable clock for deterministic tests. mode=fixed is refused when ops.meta db_profile=live. Only the owner/test harness may write it (see 0090_security.sql).

| column | type | required | default |
|---|---|---|---|
| `singleton` | boolean | yes | `true` |
| `mode` | text | yes | `'system'::text` |
| `fixed_at` | timestamp with time zone |  |  |

### `ops.meta` 

| column | type | required | default |
|---|---|---|---|
| `key` | text | yes |  |
| `value` | text | yes |  |

### `ops.schema_migrations` 

| column | type | required | default |
|---|---|---|---|
| `filename` | text | yes |  |
| `module` | text | yes |  |
| `sha256` | text | yes |  |
| `applied_at` | timestamp with time zone | yes | `clock_timestamp()` |

### `raw.collection_events` 
> Collector attempts. Collector success is NOT observation freshness; see raw.source_health.

| column | type | required | default |
|---|---|---|---|
| `event_id` | bigint | yes |  |
| `dataset_id` | bigint | yes |  |
| `object_id` | bigint |  |  |
| `attempt_started_at` | timestamp with time zone | yes |  |
| `attempt_finished_at` | timestamp with time zone |  |  |
| `outcome` | text | yes |  |
| `http_status` | integer |  |  |
| `bytes_received` | bigint |  |  |
| `record_count` | integer |  |  |
| `latest_observation_at` | timestamp with time zone |  |  |
| `retry_of_event_id` | bigint |  |  |
| `adapter_version` | text |  |  |
| `error_class` | text |  |  |
| `error_detail` | text |  |  |
| `recorded_at` | timestamp with time zone | yes | `ops.server_now()` |

### `raw.collector_configs` 

| column | type | required | default |
|---|---|---|---|
| `dataset_id` | bigint | yes |  |
| `adapter_key` | text | yes |  |
| `credential_ref` | text |  |  |
| `allowed_schemes` | text[] | yes | `ARRAY['https'::text]` |
| `allowed_hosts` | text[] | yes |  |
| `max_payload_bytes` | bigint | yes |  |
| `timeout_seconds` | integer | yes |  |
| `max_retries` | integer | yes | `3` |
| `min_interval_seconds` | integer | yes | `30` |
| `quota_per_day` | integer |  |  |
| `failure_policy` | text | yes | `'backoff_then_flag_gap'::text` |
| `enabled` | boolean | yes | `false` |

### `raw.objects` 
> Immutable original payload references (storage URI + SHA-256). Bytes live outside the database.

| column | type | required | default |
|---|---|---|---|
| `object_id` | bigint | yes |  |
| `dataset_id` | bigint | yes |  |
| `sha256` | ops.sha256_hex | yes |  |
| `byte_size` | bigint | yes |  |
| `media_type` | text |  |  |
| `storage_uri` | text | yes |  |
| `source_url` | text |  |  |
| `response_meta` | jsonb | yes | `'{}'::jsonb` |
| `received_at` | timestamp with time zone | yes | `ops.server_now()` |

### `raw.quarantine` 
> Unusable records are kept here with a reason; a missing time is never silently turned into "now".

| column | type | required | default |
|---|---|---|---|
| `quarantine_id` | bigint | yes |  |
| `dataset_id` | bigint | yes |  |
| `object_id` | bigint |  |  |
| `locator` | text |  |  |
| `reason_code` | text | yes |  |
| `excerpt` | text |  |  |
| `status` | text | yes | `'open'::text` |
| `quarantined_at` | timestamp with time zone | yes | `ops.server_now()` |

### `raw.source_health` (view)
> Per-dataset health that separates collector failure, stale observations behind a working endpoint, and archives that need no heartbeat.

| column | type | required | default |
|---|---|---|---|
| `dataset_key` | ops.key_text |  |  |
| `update_mode` | text |  |  |
| `expected_cadence_seconds` | integer |  |  |
| `last_attempt_at` | timestamp with time zone |  |  |
| `last_attempt_outcome` | text |  |  |
| `last_success_at` | timestamp with time zone |  |  |
| `newest_observation_at` | timestamp with time zone |  |  |
| `newest_observation_age` | interval |  |  |
| `health` | text |  |  |

### `ref.claim_kinds` 

| column | type | required | default |
|---|---|---|---|
| `claim_kind` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.data_modes` 

| column | type | required | default |
|---|---|---|---|
| `data_mode` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.entity_types` 

| column | type | required | default |
|---|---|---|---|
| `entity_type` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.knowledge_bases` 

| column | type | required | default |
|---|---|---|---|
| `knowledge_basis` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.mode_bases` 

| column | type | required | default |
|---|---|---|---|
| `mode_key` | text | yes |  |
| `knowledge_basis` | text | yes |  |

### `ref.mode_data` 
> Which input data modes each processing mode may read. Enforced by triggers on evidence/snapshot membership.

| column | type | required | default |
|---|---|---|---|
| `mode_key` | text | yes |  |
| `data_mode` | text | yes |  |

### `ref.processing_modes` 

| column | type | required | default |
|---|---|---|---|
| `mode_key` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.quality_flags` 

| column | type | required | default |
|---|---|---|---|
| `flag` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.reason_codes` 

| column | type | required | default |
|---|---|---|---|
| `code` | text | yes |  |
| `category` | text | yes |  |
| `description` | text | yes |  |

### `ref.record_kinds` 

| column | type | required | default |
|---|---|---|---|
| `record_kind` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.relation_types` 

| column | type | required | default |
|---|---|---|---|
| `relation_type` | text | yes |  |
| `family` | text | yes |  |
| `allowed_from_kinds` | text[] | yes |  |
| `allowed_to_kinds` | text[] | yes |  |
| `description` | text | yes |  |

### `ref.roles` 

| column | type | required | default |
|---|---|---|---|
| `role_key` | ops.key_text | yes |  |
| `description` | text | yes |  |

### `ref.task_statuses` 

| column | type | required | default |
|---|---|---|---|
| `status` | text | yes |  |

### `ref.task_transitions` 

| column | type | required | default |
|---|---|---|---|
| `from_status` | text | yes |  |
| `to_status` | text | yes |  |

### `ref.units` 

| column | type | required | default |
|---|---|---|---|
| `unit_key` | ops.key_text | yes |  |
| `dimension` | text | yes |  |
| `symbol` | text | yes |  |
| `to_base_factor` | double precision | yes | `1` |
| `to_base_offset` | double precision | yes | `0` |

### `ref.variables` 

| column | type | required | default |
|---|---|---|---|
| `variable_key` | ops.key_text | yes |  |
| `display_name` | text | yes |  |
| `value_kind` | text | yes |  |
| `dimension` | text |  |  |
| `canonical_unit` | text |  |  |
| `allowed_values` | text[] |  |  |
| `valid_min` | double precision |  |  |
| `valid_max` | double precision |  |  |
| `default_aggregation` | text | yes | `'instantaneous'::text` |
| `causal_policy` | text | yes | `'causal_ok'::text` |
| `hazard_domain` | text |  |  |
| `description` | text |  |  |


## Functions (the query entry points)

| function | purpose |
|---|---|
| `analysis.latest_observation(p_entity_key text, p_variable text, p_mode text, p_cutoff timestamp with time zone, p_basis text, p_scope text)` | Canonical freshness query: observation age, delivery delay, time since receipt, latest received vs latest accepted, verified-origin vs unverified counts. |
| `analysis.neighborhood(p_start bigint, p_max_depth integer, p_max_nodes integer, p_max_fanout integer, p_cutoff timestamp with time zone, p_relation_types text[], p_direction text, p_exclude_rejected boolean)` | Bounded breadth-first graph neighbourhood. Hard ceilings: depth 6, nodes 1000, fan-out 100. Cycle-safe; knowledge-time filtered when a cutoff is given. |
| `analysis.node_of(p_kind text, p_id bigint)` | Get-or-create the graph node for an entity/claim/record/dataset/task. |
| `core.current_versions_known_at(p_mode text, p_cutoff timestamp with time zone, p_basis text)` | Latest KNOWN version of each logical record at a cutoff; a late-arriving older version never displaces a newer one. |
| `core.records_known_at(p_mode text, p_cutoff timestamp with time zone, p_basis text)` | Records a processing mode could know at a cutoff, using the mode's knowledge basis and allowed data modes. The single door for replay and training reads. |
| `ml.labels_for_fit(p_target_id bigint, p_fit_cutoff timestamp with time zone, p_basis text)` | Labels eligible to fit a model at a cutoff: already known under the basis and not about the future. |
| `ml.series_as_of(p_entity_key text, p_variable text, p_mode text, p_cutoff timestamp with time zone, p_basis text, p_from timestamp with time zone, p_causal boolean)` | Time series visible at a cutoff for one entity/variable. Causal by default: refuses retrospective_only variables unless p_causal => false. |
| `ops.server_now()` | Server clock. Honors ops.clock fixed mode (refused on live-profile databases). All server-owned timestamps come from here. |
| `ref.check_value(p_variable text, p_num double precision, p_text text, p_unit text)` | Validates a value against its variable: kind, vocabulary, finiteness, unit dimension. |
