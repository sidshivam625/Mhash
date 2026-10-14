# How we should use the database

Recommendations for everyone writing code against it. Each one exists because it prevents a specific failure
the handoff documents warn about. SQL below was run against the dev database unless marked *(sketch)*.

## 1. Read through the knowledge functions - never `SELECT ... FROM core.records` for analysis

```sql
-- Which records could the system know at this moment, under this mode?
SELECT * FROM core.records_known_at('synthetic_scenario', '2026-10-14T04:34:00Z');

-- Freshness of one property (the single definition of age / delay / independence)
SELECT observation_age, delivery_delay, time_since_receipt,
       latest_received_claim_id, latest_accepted_claim_id,
       verified_origin_count, unverified_claim_count
FROM analysis.latest_observation('road-r12', 'accessibility', 'synthetic_scenario',
     '2026-10-14T04:34:00Z', NULL, 'direction=eastbound;section=bridge approach');
-- -> 00:04:00 | 00:04:00 | 00:00:00 ... (observed 10:00, received 10:04)

-- Past-only time series for modelling (refuses retrospective_only variables unless p_causal => false)
SELECT * FROM ml.series_as_of('dart-station-21418', 'water_column_height', 'retrospective_causal', '2011-03-11T06:00:00Z');
```

Why: the function applies the mode's knowledge basis and allowed data modes. A hand-written query that filters on
`observed_end` silently uses records that arrived later, other versions, or synthetic data.
Do not compute age in application code or in the interface; render what the query returned.

## 2. Ingest idempotently, one transaction per raw object

```sql
-- (sketch of the collector's write path)
BEGIN;
INSERT INTO raw.objects(dataset_id, sha256, byte_size, media_type, storage_uri)
  VALUES (:ds, :sha, :n, :mt, :uri) ON CONFLICT (dataset_id, sha256) DO NOTHING;
INSERT INTO core.records(dataset_id, logical_record_key, version_key, ...)
  VALUES (...) ON CONFLICT (dataset_id, logical_record_key, version_key) DO NOTHING;   -- retry = no-op
-- values, claims, links in the same transaction
COMMIT;
```

* Preserve bytes and the checksum **before** parsing; store the file outside the database, keep the URI.
* `version_key` = the source's version or a content hash. Never an import time.
* Unparseable or future-dated input goes to `raw.quarantine` with a short reason; do not coerce a missing time to "now".
* Write one `raw.collection_events` row per attempt. Set `latest_observation_at` from the *data*, not from the fetch.
* Do not use `INSERT ... ON CONFLICT DO UPDATE` or `UPDATE` on evidence - it is rejected on purpose.

## 3. Corrections, cancellations, revisions are new rows

Insert the new version, then a `core.record_links` row (`supersedes`, `corrects`, `cancels`) with a `method`.
An expired alert is a lifecycle fact (`expires_at`), not an all-clear; model "safe" as an observation, not an absence.

## 4. Use the right database role

| Role | Use for | Cannot |
|---|---|---|
| `ft_collector` | raw objects, records, values, claims, links | write assessments/tasks/models, edit configuration |
| `ft_engine` | assessments, graph, tasks, snapshots, labels, runs, predictions | write records or raw |
| `ft_api` | public submissions (limited columns), reviews, audit, task assignment | set receipt/availability/scenario time, verified origins, status, read raw |
| `ft_analyst` | read-only (incl. collection health) | write anything, read collector config |
| `ft_admin` | catalog, source configuration, registries | write evidence |

Create login roles per service from a secret store (`CREATE ROLE svc_x LOGIN PASSWORD :'pw' IN ROLE ft_collector`).
Never connect an application as `ft_owner`; that role also owns the clock and the profile switch. The API still
authenticates and authorizes every request - these roles are the second line, not the first.

## 5. Time rules

* Every timestamp is `timestamptz`; the application sends UTC instants. Keep the original text/zone in `original_time_text`/`original_tz`.
* The application's own clock should be injectable for tests; the database's `ops.clock` fixed mode exists only for
  database tests and is refused once `db_profile = 'live'`. A request parameter must never choose "now".
* Unknown stays unknown (`observed_time_quality = 'unknown'`, both times NULL). Interval observations use start/end.

## 6. Modelling workflow (first target: DART 21418 measurement forecast)

1. Register the dataset/entity (done in fixture 20) and obtain the file; recompute SHA-256, store the raw object, set the asset to `downloaded`/`parsed`.
2. Load rows as `archive` records; raw water column as `water_column_height` (m); the published fitted tide/residual as
   `retrospective_only` variables; keep the unexplained extra field in `payload` with flag `extra_field_unverified`.
3. Define features in `ml.feature_definitions` (`causal_policy = 'causal'`); the database rejects any that read a non-causal variable.
4. Create a snapshot in mode `retrospective_causal`, add `snapshot_inputs` (values, not records), **seal** it with its checksum.
   Put arrays `X, M, A, Q` in a file; reference it with `file_uri` and `index_maps`.
5. Baselines first: persistence, then local trend, then lag regression. Record each as a `model_runs` row
   with `baseline_run_id`; the split columns plus `max_target_horizon_seconds` make leaking targets impossible to store.
6. Metrics per horizon/regime (quiet vs event) in `ml.model_metrics`; `skill_vs_persistence` may be negative - store it.
7. Forecasts go to `ml.predictions` with the historical `forecast_origin_at`; `generated_at` is stamped by the server.
   A forecast of a station measurement is not report truth, coastal danger or evacuation advice.

## 7. Caching and derived data

Key a cached assessment by `(entity, variable, scope, run_mode, knowledge_basis, evidence_cutoff, rule_version, authorization scope)`.
`analysis.assessment_versions` already enforces that tuple plus `input_hash` as unique, so re-evaluation is idempotent.
Invalidate on a new known record/relation or a new rule/model version. Never reuse a live result in a replay or the reverse.

## 8. Scaling - measure first

* Start with the indexes shipped. Add partitioning of `core.records`/`core.record_values` by `observed_end` (or dataset)
  only when a measured query or load needs it; the identity key must then include the partition column.
* Keep large raw files, tensors and model artefacts out of rows (immutable URI + checksum).
* Use PostGIS only for geography (`ST_DWithin` on `geography`); do not infer physical relations from distance.
* A graph database, message broker or vector index is a later decision with a measured reason.

## 9. Migrations and environments

* Forward-only. The runner records each file's SHA-256 and **refuses to run if an applied file was edited** - add a new migration.
* Each file starts with `-- module:` and `-- requires:`; each new table adds its own GRANTs.
* Destructive changes (dropping data, `docker compose down -v`, which deletes the `ftdata` volume) need explicit approval.
* Tests and experiments use the disposable database from `docker compose run --rm test`, never the working one.
* Before any shared/exposed deployment set `UPDATE ops.meta SET value='live' WHERE key='db_profile'` (irreversible by design), load no fixtures,
  and create login roles from secrets. Do not expose port 5432/55432 beyond loopback.

## 10. Things not to do

* Put a "trust %" in `probability_current_state` without a validated, calibrated target.
* Treat `declared_origin_key` as independence, or a copy as a new observation.
* Train on `ml.predictions` or on your own scores as if they were labels; labels point at observed values or adjudications.
* Fit scalers, imputers, tide fits or feature selection on data after the training cutoff; record fit dependencies on the run.
* Load fixtures into a database that has been marked live, or connect the fictional road/shelter entities to the DART experiment.
* Interpret the unexplained DART extra field, or fill a missing geometry/time with a guess.
