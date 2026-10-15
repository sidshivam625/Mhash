# Feature register and inspection report

Statuses: **implemented** (exists and runs), **tested** (exists and has passing checks - the scope of the check is stated),
**experimental**, **designed** (specified only - never shown as working), **blocked** (reason given), **disabled**.
Last updated 14 Oct 2026.

## Inspection report (start of this increment)

| Area | Finding |
|---|---|
| Existing application | None. The repository contained only `README.md` (branch rules), `plan.md`, `ai_agent_security.md`, `adverserial_tests.md`. No code, manifests, migrations, tests or CI. |
| Database | None existed. Now: PostgreSQL 16 + PostGIS 3.4 in Docker (see [database design](database/README.md)). |
| Ingestion | Structured observations and bounded CSV preview/commit now preserve raw files and idempotent evidence. Separate service credentials are provisioned locally. No scheduled external collector. |
| Assessment | Read-time workspace freshness from the canonical SQL function; limited categorical disagreement/state-change comparison. No model engine or complete lifecycle processor. |
| Prediction | Target and feature *definitions* for DART 21418 only. No data loaded, no model run, no forecast value exists. |
| Interface | `app/public`: community briefing, asset search, evidence drawer/timeline/replay, analyst import/review/source screens, responder field drafts and assigned-check reads. See [application.md](application.md). |
| Security | Local access-key sessions, role/incident checks, separate DB service logins, strict write schemas, same-origin writes, bounded inputs and text-only rendering. Prototype identity, not production SSO. |
| Verification | Only `docker compose run --rm test` (below). No linters, scanners, dependency or secret checks have been run. |
| Data readiness | DART 21418: registered `listed_only` with a **team-reported** SHA-256 (`137061…9333`); not downloaded. USFS shapes, Eaton damage inspections, earthquake catalogue and the team's DART inventory were described by the team but are not in the repository. |

## Checks actually run

| Command | Result |
|---|---|
| `docker compose run --rm migrate` (empty -> current) | 12 migrations applied (11, then the comments migration); a further run applied 0 |
| `docker compose run --rm fixtures` (twice) | loaded; second run skipped the road/shelter scenario (idempotent) |
| `docker compose run --rm test` | 243 assertions passed, 0 files failed (disposable database, PostGIS 16-3.4) |

Not run: static analysis, dependency/secret scans, browser tests, load/performance tests, any HTTP-level test (no HTTP layer).
The denial tests assert the expected SQLSTATE; I have **not** individually audited that each denial fires for the intended reason -
that security review was deferred at your request and should be done before relying on them.

## Register

### Core

| Feature | Status | Scope / honest note |
|---|---|---|
| Immutable raw object references + checksum | tested | DB level (`raw.objects`, append-only, unique per dataset+hash) |
| Versioned records, typed values, idempotent identity | tested | DB level; retry and revision behaviour asserted |
| Server-assigned receipt time; unknown/future time handling | tested | DB level (live future time rejected, unknown stays NULL) |
| Quarantine of unusable input | tested | table + bounds; no parser feeds it |
| Collector configuration (allowlist, size/time limits, no inline secrets) | tested | constraints only; **no collector exists to obey them** |
| Source health (collector failure vs stale observations vs archive) | tested | `raw.source_health`; the `2 x cadence` factor is an assumption |
| Entities, namespaced aliases, identity confirmation rules | tested | DB level |
| Typed claims; declared vs verified origin; independence counts | tested | on the fictional fixture |
| Freshness / age / delivery delay (A01-A04) | tested | `analysis.latest_observation`; fixture data only |
| Replay cutoffs and mode isolation (A10, S22/S23) | tested | records, relations, assessment evidence, labels |
| Typed graph with bounded traversal (A11) | tested | `analysis.neighborhood`; ceilings depth 6 / nodes 1000 / fan-out 100 |
| Verification tasks: dedupe, transitions, review-based resolution | tested | DB level; ranking policy not implemented |
| Assessment versions (no free-floating percentage, idempotent) | tested | storage and guards; **no assessment engine** |
| Comparability / conflict classification | implemented | Workspace derives limited categorical comparisons by entity/property/scope/unit/time; not a trained classifier or persisted comparison engine |
| Lifecycle semantics (update/cancel/expiry != all-clear) | designed | columns and link types exist; processing rules not written |
| Protected API | implemented | Node HTTP API with server-side scoped local sessions and separated DB credentials; see application documentation |
| Interactive overview, evidence drawer, replay, offline state | implemented | Existing SQL evidence, explicit synthetic replay, field draft queue; cold offline startup is not implemented |
| Least-privilege DB roles, column-level grants | tested | SQL boundary only; login roles not created |
| Row-level security by incident visibility | designed | `incidents.visibility` exists, not enforced by the DB |
| Audit log | implemented | append-only table; application claim-review actions now write actor-attributed audit entries |

### Synthetic world generator (`sim/`)

| Feature | Status | Scope / honest note |
|---|---|---|
| Wildfire (US), tsunami (Japan), flood (India) world models with hidden ground truth | tested | 11 unit tests; plausible dynamics, simplified physics; fictional places |
| Six source types (official, facility, report numbers, report text, citizen, news/social) with delay, error, copies, outages | tested | structured and unstructured, official and unofficial |
| Density presets (rich, sparse_structured, sparse_unstructured, degraded) | tested | different amounts of data are parameters, not edited rows |
| Loader into the evidence tables (records, claims, origins, links, reviews at scenario time) | tested | disposable database, then 12 runs in the dev database; read back by the existing app |
| Picture-accuracy scoring against the hidden truth (`sim/picture_accuracy.sql`) | implemented | measures the simulator's assumptions, not real-world accuracy |
| Hazard-aware freshness thresholds | designed | thresholds are shared across hazards today, so rich tsunami runs look mostly stale |
| Real text extraction for free-text sources | designed | unstructured claims are generated with their passage, flagged `simulated_extraction` |

### Predictive demonstration (DART 21418)

| Feature | Status | Note |
|---|---|---|
| Dataset / entity / inventory registration | implemented | asset `listed_only`; coordinates and operator unknown |
| Target and feature definitions (15/30 min horizons) | implemented | configuration, not operational guarantees |
| Causal policy for fitted tide / residual | tested | triggers reject them from causal features and snapshots |
| Sealed feature snapshots, split-leak protection | tested | with stand-in numbers, not DART |
| DART data load and unit/provenance check | **blocked** | needs a decision to download (~377 KB) and a loader that recomputes the SHA-256 |
| Persistence baseline, trend, lag regression | designed | no model has run; no metrics or forecasts exist |
| GRU-D-style comparison | designed | after baselines |
| Held-out report (days 1-8 / 9-10 / 11-20) | designed | the event falls in the test period; report quiet-period training honestly |

### Innovation experiments (must stay visible)

| Property-specific persistence curves; Markov freshness (Objective 5) | tested | Four baseline models (last-state persistence, age-based decay, source+age, two-state Markov) + Brier, log-loss, calibration (ECE), and missing-label evaluation in `engine/` (tested on synthetic simulator ground truth; see `run_reliability_baselines.py`) |
| Bayesian evidence fusion; subjective logic / Dempster-Shafer | designed | origin model exists in the DB; no inference code |
| Adaptive verification (Whittle-inspired) | designed | task and factor storage exist; a heuristic, not proven optimal |
| Graph-derived features | designed | typed graph exists |
| Temporal graph network | designed | blocked on defensible multi-entity relations and enough temporal data |
| Additional hazards | designed | schema is hazard-neutral; each source still needs its own suitability check |
| Calibration / failure explorer | designed | needs real held-out outputs |

## Next missing milestone

The ingestion/exploration increment is documented in [application.md](application.md). It adds migration
0091 (workspace jobs/channels and cutoff-aware reviews), fixture 40, service provisioning, a usable local
frontend and HTTP/database integration tests. The original inspection and SQL-check history above is
retained; application checks and limitations are described in the application document.

1. Decide on downloading the DART file; write the loader (parse, recompute checksum, load as archive records, quarantine failures).
2. Extend the implemented road/shelter workspace with registered external adapters, durable worker execution, and the model integration contract.
3. Carry out the deferred security review (read each denial's reason; add API-level tests).
