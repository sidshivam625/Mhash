# Source analysis: conflicts, gaps and decisions

What I found reading the six handoff documents (master handoff, predictive/schema review, kickoff prompt, build guide,
security rules, security test catalogue) before designing the database, and how the schema resolves each point.
The master handoff states that the predictive/schema review supersedes earlier file/entity/timestamp interpretations;
this follows that rule.

## Which repo files were out of date

`plan.md`, `ai_agent_security.md` and `adverserial_tests.md` in the repo are byte-for-byte (ignoring line endings) the
build guide, security rules and security catalogue from the bundle. The three **newer** documents - master handoff,
predictive/schema review, kickoff prompt - were not in the repo. They are now in [`docs/handoff/`](../handoff/), and
`plan.md` carries a supersession notice and corrected schema sections.

## Conflicts between documents

| # | Conflict | Decision in the database |
|---|---|---|
| 1 | `assets` means operational objects (build guide) *and* source files (schema review) | `core.entities` = stations/roads/shelters/decisions/events; `core.data_assets` = files. No table is called `assets`. |
| 2 | Build guide times (`observed_at, published_at, received_at, recorded_at`) vs handoff (`observed_start/end, issued_at, source_updated_at, available_at, ingested_at`) | Handoff names. Mapping: `published_at -> issued_at`; `received_at/recorded_at -> ingested_at` (server) with the raw fetch time on `raw.objects.received_at`; `claimed_valid_* -> valid_from/to`; `expires_at` kept (CAP lifecycle). |
| 3 | `data_mode: replay, synthetic: true` in the claim example vs "live, synthetic, replay, experimental must be separated" | "Replay" is not a kind of *data*. Two axes: input `data_mode` (live/archive/synthetic) and output `processing_mode` (six values) with a legal mode x basis x data matrix (`ref.mode_bases`, `ref.mode_data`). |
| 4 | Three replay modes in the review (local, historical availability, retrospective causal) vs two in the build guide (live, replay) | Review's three plus `live`, `synthetic_scenario`, `experimental`; each mode has exactly one knowledge basis (experimental must name one). |
| 5 | Review: "`ingested_at` server-controlled" vs synthetic scenario fixture needing receipt times like 10:04 | Synthetic records carry `scenario_received_at` (allowed only for synthetic data); `ingested_at` stays the real insert time. |
| 6 | Build guide asset `criticality` vs inventories "only against a defined denominator" | Criticality lives on `analysis.inventory_members` (per layer), not on the entity. |
| 7 | Build-guide `probability_current_state` field vs "no universal trust percentage" | Column kept but `CHECK` forces NULL unless `calibration_status = 'calibrated'`. |
| 8 | Build guide ML table list (`model_runs, predictions ...`) inside "analysis" vs master "analysis" containing models | Separate `ml` schema so a statistics-only deployment needs no trust tables; it is logically part of *analysis*. |
| 9 | Build guide `review_state` on the claim vs "immutable evidence" | Claims are immutable; review state is derived from `analysis.review_events` + dataset `requires_review` (`analysis.claim_review_state`). |
| 10 | Build guide endpoints `/assets` vs `entities` | `plan.md` note: endpoint names should be adapted to `entities`; no API exists yet. |

## Gaps in the documents (decided, but yours to confirm)

| Gap | What I did |
|---|---|
| The team's **revised record catalogue** (datasets/entities/versioned records, "three incident entries") is described, never supplied | Reconstructed from the description. The review mentions "three incident entries" without naming them; fixtures only add Tohoku earthquake + tsunami (linked as cascading incidents) and the fictional flood. **Diff against your draft and add your real incident rows.** |
| No database engine was fixed in the bundle ("prefer PostgreSQL with PostGIS if agreed"; build guide also allows SQLite) | PostgreSQL 16 + PostGIS 3.4 in Docker, as you directed. DuckDB/SQLite were discussed and not used. |
| No auth/user model | `ops.actors` is attribution only; real identity/role must come from verified credentials. DB group roles added as a second line. |
| DART station coordinates and operator not given | Entity geometry NULL (never guessed); upstream producer registered as "confirm operator". |
| The DART file's 11th/extra field meaning unknown | Preserved in `payload`, flag `extra_field_unverified`; no variable invented. |
| Incident occurrence/revision times not given | Left NULL with a note; USGS event time vs update time must be stored separately when the catalogue is loaded. |
| "Tolerance epsilon", horizons, `2 x cadence` staleness factor | Targets carry tolerance/horizon as data; the `source_health` factor of 2 is labelled a product-rule assumption. |
| Which exact `available_at` basis values are valid | Free text with a mandatory basis; tighten once the first historical-availability source is chosen. |
| Row-level scope (private incidents/organizations) | `incidents.visibility` exists; RLS designed, not built. |

## Requirements that shaped specific objects

| Requirement (source) | Object |
|---|---|
| Unknown times stay unknown; import time must not manufacture a source version (review s4, handoff s5) | `observed_time_quality`, version-key uniqueness, `normalization_version` outside identity |
| Publisher vs upstream producer (review s4) | `core.datasets.publisher_org_id / producer_org_id` |
| Nearby coordinates or names alone cannot establish identity (handoff s5, review s4) | `core.entity_aliases` CHECK + one confirmed alias per provider id |
| Zero / missing / carried-forward / imputed / predicted stay distinct (handoff s8) | `quality_flags` (`forward_filled`, `imputed`), predictions in a separate schema |
| Future-fitted tide excluded from causal features (review s3, handoff s6) | `ref.variables.causal_policy` + triggers |
| Training labels must fall inside the training period; label-known time (review s9) | `ml.labels.label_known_at`, `ml.labels_for_fit` |
| Windows crossing fit cutoffs removed (review s9) | `model_runs` split CHECKs with `max_target_horizon_seconds` |
| Forecast origin vs actual generation time (review s11) | `ml.predictions.forecast_origin_at` / server `generated_at` |
| Collector health separate from data quality and claim assessment (handoff s4) | `raw.collection_events`, `raw.source_health` |
| Dedupe tasks and work; bound graph and queues (handoff s7, s13) | `verification_tasks.dedupe_key`, `analysis.neighborhood` ceilings |
| Public input cannot set trusted fields (security rules s2) | column-level grants for `ft_api`; `declared_` vs `verified_origin_id` |
| Fixed connector registry, bounded fetch (security catalogue s5) | `raw.collector_configs` allowlist, size/time limits, no inline secrets |
