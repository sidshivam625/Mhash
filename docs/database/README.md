# Central database: design

One PostgreSQL + PostGIS database holds every dataset, every claim, every assessment and every model
input/output, so any analysis (freshness, conflict, graph, forecast) reads the **same evidence through the
same rules**. It runs in Docker. Nothing here is hazard-specific: a new hazard or model adds rows to
registries and a dataset, not tables.

**Status (measured 14 Oct 2026, PostGIS 16-3.4 in Docker):** 13 forward-only migrations apply cleanly to an
empty database and re-apply as a no-op; 243 database-level assertions pass against a disposable database
(`docker compose run --rm test`). That shows the stated constraints behave as written. It does **not** show
that an application works. The new local ingestion/exploration app and its separate checks are described
in [application.md](../application.md); no external collector or trained model is connected.

## Run it

```bash
cp .env.example .env            # then set FT_DB_PASSWORD (dummy values only in git; .env is ignored)
docker compose up -d db         # PostgreSQL + PostGIS on 127.0.0.1:55432
docker compose run --rm migrate # apply pending migrations (forward-only, checksummed)
docker compose run --rm fixtures# fictional road/shelter scenario + DART 21418 registration (dev/staging only)
docker compose run --rm test    # builds a DISPOSABLE database, migrates, runs db/tests, drops it
```

Connect: `docker compose exec db psql -U ft_owner -d fftrust`.
Modules are selectable: `FT_MODULES=base,catalog,raw,records,ml docker compose run --rm migrate` installs a
statistics-only profile with no trust/graph tables.

## Shape

```mermaid
flowchart LR
  subgraph raw[raw - original bytes + collector health]
    OBJ[objects<br/>sha256, storage_uri]-->EVT[collection_events]
    QUA[quarantine]
  end
  subgraph core[core - catalog + immutable records]
    DS[datasets]-->REC[records<br/>versioned, append-only]
    ENT[entities + aliases]-->REC
    REC-->VAL[record_values<br/>typed value, unit, datum]
    REC-->LNK[record_links]
  end
  subgraph analysis[analysis - trust layer]
    CLM[claims]-->ASM[assessment_versions]
    ORG[origins]-->CLM
    REL[relations<br/>typed graph]-->ASM
    ASM-->TSK[verification_tasks]-->REV[review_events]
  end
  subgraph ml[ml - derived, never evidence]
    FD[feature_definitions]-->SNAP[feature_snapshots<br/>sealed]
    SNAP-->RUN[model_runs]-->PRD[predictions]
    LBL[labels]-->RUN
  end
  OBJ-->REC
  REC-->CLM
  VAL-->SNAP
  PRD-.optional bridge.->ASM
```

| Module | Schemas / migrations | Needs | Gives you |
|---|---|---|---|
| `base` | `ops`, `ref` - 0001, 0011 | - | server clock, actors, audit, registries (modes, units, variables, reason codes) |
| `catalog` | `core` - 0002 | base | organizations, incidents, datasets, entities, namespaced aliases |
| `raw` | `raw` - 0003 | base, catalog | immutable object refs, collector config, collection events, quarantine, `raw.source_health` |
| `records` | `core` - 0004 | base, catalog, raw | data assets, versioned records, typed values, links, **knowledge-time functions** |
| `trust` | `analysis` - 0005-0008 | records | origins, claims, typed graph, assessments, tasks, reviews, inventories, `latest_observation()` |
| `ml` | `ml` - 0009 | records | targets, features, sealed snapshots, labels, runs, metrics, predictions, `series_as_of()` |
| `bridge_ml_trust` | 0010 | trust, ml | the only path from a prediction to an assessment |
| `security` | 0090 | base | least-privilege group roles and column-level grants |

`trust` and `ml` are independent: a trust-only or statistics-only deployment works without the other.
(`ml` is a logical part of the handoff's *analysis* section; it is a separate schema so it can be installed alone.)
Every table is listed with its columns in the generated [schema-reference.md](schema-reference.md).

## The seven ideas that make it reusable

1. **Evidence is append-only.** `core.records`, `record_values`, `claims`, `assessment_versions`, `predictions`,
   `model_runs`, `raw.objects`, `audit_events` reject UPDATE, DELETE and TRUNCATE for every role including the owner.
   A correction, revision or cancellation is a **new version plus a link** - history is never edited.
2. **Identity is the source's, not ours.** `UNIQUE (dataset_id, logical_record_key, version_key)`. The version
   key is a source version or stable content hash, never an import timestamp, so a retry is a no-op. A new
   normaliser changes `normalization_version` on values, not the source version.
3. **Times are different things** (table below). The server stamps `ingested_at` (a client value is
   overwritten); a 2011 observation imported in 2026 keeps a 2026 receipt time.
4. **"What was known at T" has one definition.** `ref.knowledge_bases` says how knowledge time is decided and
   `core.records_known_at(mode, cutoff)` applies it. Analyses read through it (or `analysis.latest_observation`,
   `ml.series_as_of`), so future records, versions and labels cannot leak into an earlier cutoff.
5. **Input data mode and processing mode are separate axes.** A record is `live | archive | synthetic`. Every
   derived output carries one of six processing modes. `ref.mode_data` says which inputs each mode may read;
   triggers enforce it, so a live assessment cannot cite synthetic evidence.
6. **Assertions, independence and models are separate layers.** A *claim* is one statement about one
   (entity, property, scope). A *verified origin* - set only by server-side code - is the unit of independence;
   a client's declared origin is stored but never counts. Predictions live in `ml` and reach `analysis` only through
   the bridge as context; they are not claims, observations or labels.
7. **Vocabulary is data.** Variables, units, reason codes, relation types, entity types and task transitions
   are rows in `ref.*`. A variable has a `causal_policy`: `causal_ok`, `retrospective_only` (e.g. NOAA's tide fit that
   extends past the March 2011 event) or `label_only`. Triggers keep non-causal variables out of causal features
   and snapshots.

### Time fields

| Column | Where | Meaning | Set by |
|---|---|---|---|
| `observed_start/end` + `observed_time_quality` | record, claim | when the condition was observed; `unknown` keeps both NULL | source |
| `issued_at`, `source_updated_at` | record | source issue / revision time | source |
| `available_at` + `available_at_basis` | record | verified availability of *this version*; needs a stated basis | importer |
| `ingested_at` | record | actual local receipt | **server** |
| `scenario_received_at` | record | synthetic scenario's receipt clock; synthetic data only | scenario |
| `valid_from/to`, `expires_at` | record, claim | source-asserted applicability / information expiry (expiry is not an all-clear) | source |
| `known_from/known_to` | link, relation | when the system learned / retracted a relationship | **server** |
| `evaluated_at`, `evidence_cutoff` | assessment | assessment time and the knowledge boundary it used | engine |
| `forecast_origin_at`, `input_cutoff` | prediction | reference time of a forecast (may be historical) | model run |
| `generated_at` | prediction | when the model actually ran | **server** |
| `label_known_at` | label | when the label became known under its basis | labeller |

### Processing modes

| Mode | Reads data mode | Knowledge basis | Use |
|---|---|---|---|
| `live` | live | `local_receipt` | current operation (evaluation time cannot be in the future) |
| `local_replay` | live | `local_receipt` | what the system knew at an earlier time |
| `historical_replay` | archive | `historical_availability` | needs a verified `available_at`; otherwise nothing is "known" |
| `retrospective_causal` | archive | `observation_time` | past-only features; **no claim** about emergency-time delivery |
| `synthetic_scenario` | synthetic | `scenario_clock` | fictional replay |
| `experimental` | any | caller must name one | isolated experiments |

## Rules the database enforces (and where they are tested)

| Rule | Mechanism | Test file |
|---|---|---|
| Receipt time is server-assigned | trigger overwrites `ingested_at`; API role has no column grant | `10_`, `60_` |
| Evidence cannot be edited or deleted | append-only triggers (row + TRUNCATE) | `10_`, `20_`, `30_`, `40_`, `50_` |
| Retry/re-import creates no new version | unique source identity + `ON CONFLICT DO NOTHING` | `10_` |
| Unknown time stays unknown; future live time rejected | CHECKs + insert trigger (quarantine instead) | `10_`, `70_` |
| Age = `cutoff - observed_end` of newest eligible observation; delivery does not reset it | `analysis.latest_observation` | `20_` |
| Older late arrival never replaces newer; copies add no independent support | selection by `observed_end`; verified vs unverified origin counts | `20_` |
| Capacity update does not refresh road access | per (entity, variable, scope) selection | `20_` |
| Replay cutoff excludes later records, links, evidence, labels | `record_knowledge`, relation `known_from`, evidence trigger, `labels_for_fit` | `20_`, `30_`, `40_`, `50_` |
| Modes cannot mix (synthetic into live) | `ref.mode_data` triggers; mode/basis FK | `20_`, `40_`, `10_` |
| Graph traversal is bounded and cycle-safe | `analysis.neighborhood` with hard ceilings; one live edge per (from,to,type,method) | `30_` |
| A task is resolved only by reviewed evidence for the right property and time; no duplicate task | transition table + guard trigger + `dedupe_key` | `30_` |
| No trust percentage without calibration | `CHECK (probability IS NULL OR calibration_status='calibrated')` | `40_` |
| Future-fitted data stays out of causal features/snapshots | `causal_policy` triggers | `50_` |
| Sealed snapshot is immutable; chronological split cannot leak targets | seal trigger; split CHECKs using the max horizon | `50_` |
| No fabricated forecast; origin ≠ generation time; negative skill is storable | prediction CHECKs; `generated_at` server-stamped | `50_` |
| Public API role cannot set trusted columns or touch raw/assessments/models | column-level GRANTs | `60_` |
| Collector must declare host allowlist, size, timeout; no inline secrets | CHECKs on `raw.collector_configs` | `60_` |
| Collector success ≠ fresh data; archives need no heartbeat | `raw.source_health` | `70_` |
| Listed ≠ downloaded; team-reported ≠ verified checksum | `data_assets` CHECKs | `70_` |
| Name/spatial match cannot confirm identity without a reviewer | alias CHECK + partial unique index | `70_` |

## Adapting it

* **New hazard / sensor / variable:** insert into `ref.variables` (set `causal_policy`), a `core.datasets` row,
  entities, then records + values. No migration.
* **New analysis type:** read through the knowledge functions; write results to your own tables in a new module
  (`-- module:` / `-- requires:` header, own GRANTs). Keep model output out of `core` and `analysis.claims`.
* **New target or feature:** rows in `ml.target_definitions` / `ml.feature_definitions`; the target kind decides
  which labels are legal (a measurement forecast is not claim consistency).
* **Different architecture:** the contract is the tables and the functions in [usage-guide.md](usage-guide.md), which
  any language can call over SQL. Services can be added later without schema changes; a graph database or stream
  processor is not needed until measurements say so. PostGIS is used only for entity geometry and distance filters.

## What is not built (do not assume it exists)

* A local API/interface and structured/CSV ingestion now exist in `app/` (see [application.md](../application.md)).
  External feed collectors and model integration are not implemented.
* The 5,025 DART rows are **not loaded**. The file is registered `listed_only` with a *team-reported* checksum; downloading
  it needs a decision (filename `dart21418_20110301to20110320_meter.txt`, ~377 KB, NOAA NGDC) and a loader that recomputes the SHA-256.
* Row-level security by incident visibility is **designed, not implemented**: `core.incidents.visibility` exists, but the API
  must still filter every read. Login roles are not created (only NOLOGIN group roles); deployments create them from a secret store.
* `ml.model_runs` is append-only, so a run is written when it finishes (including `failed`/`unavailable`); there is no live "running" row.
* Entity geometry corrections are not versioned. Every new table needs its own GRANTs (the default-privilege rule covers SELECT only).
* Tensors (`X, M, A, Q`) live in files referenced by `feature_snapshots.file_uri`; no file store is set up.
* Embeddings / pgvector are not installed (retrieval is optional and would be a separate module).
* No performance measurement has been made; the indexes are for expected query paths, not tested at scale.
* The team's own "revised record catalogue" was described but not supplied, so this schema is a reconstruction from the
  description - diff it against your draft ([source-reconciliation.md](source-reconciliation.md)).

## Files

```
docker-compose.yml          db + one-shot migrate / fixtures / test services (project name: fftrust)
.env.example                dummy settings; copy to .env (ignored by git)
db/migrations/              0001-0011 forward-only modules, 0090 security; header '-- module:' / '-- requires:'
db/fixtures/                10 fictional road/shelter scenario, 20 DART 21418 registration, 30 experiment definitions
db/tests/                   SQL assertion suites run against a disposable database
db/scripts/                 migrate.sh, test.sh, load-fixtures.sh, schema_reference.sql
docs/database/              this file, usage-guide.md, source-reconciliation.md, schema-reference.md (generated)
```
