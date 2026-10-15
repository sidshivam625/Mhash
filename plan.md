# Disaster Information Trust System

## Updated research design and 36 hour hackathon build guide

**Version:** 2.1 (v2.0 build guide + schema corrections from the later handoff)  
**Date:** 14 October 2026  
**Planning assumptions:** Five team members, 36 hours, one flood scenario, one region, and a thin interactive interface. Adapt the ownership plan for the actual team.  
**Deliverable:** A development blueprint. The endpoints, schemas, experiments, and acceptance checks below are proposed contracts; they are not claims that the application has already been implemented or validated.

> **v2.1 notice (14 Oct 2026).** The later [master handoff](docs/handoff/master-handoff.md) and
> [predictive/schema review](docs/handoff/predictive-and-schema-review.md) supersede this guide wherever file, entity and
> timestamp naming conflict. The database now exists and implements the corrected model: see
> [docs/database/README.md](docs/database/README.md), the [decision log](docs/database/source-reconciliation.md) and the
> [feature register](docs/feature-register.md). Sections 7, 13 and 18 below carry the corrections; the rest is unchanged research
> and planning. The JSON examples in section 7 keep their v2.0 field names - use the mapping table, not the examples, when writing code.

The system maintains an evidence-supported estimate of current disaster conditions, identifies where that estimate is ageing, incomplete, or contested, and prioritises observations that could improve important decisions. The interface must make the evidence, uncertainty, and next verification action understandable.

Build a complete workflow: collect information, preserve its original times and provenance, reassess relevant claims, follow dependencies to affected decisions, and expose the result through a map, evidence drawer, and verification queue. Retain advanced modelling as bounded innovation experiments. Keep assumptions and experimental results visibly separate from verified observations.

---

## 1 What remains in the updated scope

The original design is retained, with corrections to timestamp handling, probability interpretation, source dependence, and verification scheduling. Advanced capabilities are included at different implementation depths so that the integrated application can remain dependable within 36 hours.

| Capability | Working application target | Innovation target | Evidence required |
|---|---|---|---|
| Timestamped ingestion | Two accessible feeds, manual input, immutable raw records | Additional source adapters using the same contract | Real payloads and adapter checks |
| Freshness | Property-specific rules and reassessment timers | Survival/persistence model and two-state Markov comparison | Documented parameters; calibration only with suitable labels |
| Source reliability | Separate authority, competence, measurement method, and delay | Bayesian source model with explicit priors | Temporally aligned adjudicated outcomes |
| Provenance | Explicit origin groups and version chains | Inferred copying relationships with uncertainty | Original IDs, citations, text evidence, or audited links |
| Evidence fusion | Traceable support and conflict indicators | Bayesian inference; subjective-logic representation; Dempster-Shafer conflict diagnostic | Coherent definitions and independence assumptions |
| Graphs | Typed temporal evidence and asset dependencies | Probabilistic graph inference and a temporal GNN experiment | Relationship rules, time-safe evaluation, baseline comparison |
| Verification scheduling | Decision-impact ranking | Compare oldest-first and a Whittle-inspired policy | Action costs, expected delay, and clearly stated model assumptions |
| Situation assessment | Critical evidence requirements and coverage gaps | Learned decision-risk assessment | Expert labels and consequential-error measures |
| Interface | Overview, layer detail, why drawer, tasks, replay | Dependency exploration and model-comparison visualisations | Interaction tests and reader comprehension |
| Evaluation | Deterministic replay, invariants, integration and load checks | Calibration plots and model ablations | Labels, denominators, measured results, and limitations |
| Broader coverage | One fully connected hazard workflow | Additional hazard fixtures and reusable schemas | Each source and hazard validated separately |

**Completion rule:** A method is implemented only if it runs and produces inspectable output. An unavailable experiment stays labelled as a design or research extension. Do not substitute scripted output for a claimed trained-model result.

## 2 Define the demonstration and its decisions

Use one region with approximately ten road segments, two shelters, one water gauge, and 30 to 50 replay events. Those quantities are planning choices, not operating limits.

Assess three separate properties:

- Road accessibility, including section and travel direction.
- Shelter remaining capacity, separate from operational status and access.
- Warning lifecycle, retaining the issuing authority and applicable scope.

The main decision requirement is access to a shelter. A recent capacity count can be well supported while access remains uncertain because a road observation predates a relevant river rise.

The integrated demonstration must show that:

1. A newly received report can already be old.
2. Relevant conditions can trigger reassessment without proving that a claim is false.
3. Republishing one observation does not create fresh independent evidence.
4. Comparable disagreements remain visible.
5. A graph identifies dependent assessments that need rechecking.
6. A verification task specifies the missing observation.
7. A later applicable update changes the assessment while retaining history.

Maintain two modes. **Live mode** presents actual collected records and their actual timestamps. **Replay mode** uses a controlled scenario clock and clearly identified recorded or synthetic events. A replay map should retain a visible replay label.

## 3 Divide work around shared contracts

All members receive the same fixture package and schema during the first two hours. The interface uses mock responses immediately; the engine uses fixture claims immediately. Integration then replaces mocks without changing the contract.

| Owner | Main responsibilities | Receives | Produces | First checkpoint |
|---|---|---|---|---|
| A Data engineer | Source register, collectors, normalisation, raw storage, source health | Schema and chosen sources | Normalised claims, collection events, sample payloads | Two real payloads and one adapter by hour 6 |
| B Assessment engineer | Freshness, lifecycle, comparability, source assumptions, model experiments | Claims, clock, relevant conditions | Versioned assessments and reason codes | Baseline assessment function by hour 6 |
| C Graph and backend engineer | Storage, API, entity IDs, provenance, dependencies, task generation | Claims and assessment contract | API responses, relationships, affected decisions, tasks | Fixture API and graph traversal by hour 6 |
| D Interface and visualisation engineer | Reader modes, overview, layer detail, why drawer, replay, comparison views | Mock API responses and scenario | Interactive evidence inspection and verification workflow | Connected screen skeleton by hour 6 |
| E Integration and evaluation lead | Replay, acceptance tests, integration, release, demonstration; time-limited graph experiment | Shared fixtures and each component | Expected outcomes, test reports, reproducible startup, demo recording | Replay runner and initial checks by hour 6 |

Each owner tests their component. E owns the shared acceptance suite and integration checkpoints, rather than becoming the only tester. C supports E on graph experiments; B supports interpretation. Experimental work starts only after the first integrated workflow exists.

### Ownership and communication rules

- A owns adapters and source configuration. B owns assessment and model logic. C owns persistence, relationships, and public API. D owns interface components. E owns replay, shared tests, release instructions, and integration decisions.
- One owner approves schema changes. Increase `schema_version` when a change affects consumers.
- Keep branches short. Integrate working increments at checkpoints; avoid a final-hour merge of isolated components.
- At each checkpoint, report what runs, what contract changed, what test failed, and the next dependency.
- Freeze fixture IDs and scenario times early. Record later corrections explicitly.
- Use one shared collector and cache. Team members should not independently poll the same operational feed.

### Smaller teams

| Team size | Division |
|---|---|
| Four | A data; B assessments; C backend/graph/integration; D interface. Everyone owns tests; rotate release checks. |
| Three | A data/backend; B assessment/graph; C interface/replay/demo. Reduce experimental depth and asset count. |
| Two | A backend/assessment; B interface/replay/testing. Use one road workflow and one dependent shelter-access assessment. |

## 4 Schedule the 36 hours

Times below are hours since kickoff. Interface work is continuous, rather than postponed until the end.

| Hours | A Data | B Assessment | C Graph and backend | D Interface | E Integration | Exit condition |
|---|---|---|---|---|---|---|
| 0 to 2 | Check source access | Define flags | Freeze contracts | Define screens | Define scenario and expected outcomes | One shared fixture and ownership plan |
| 2 to 6 | Build first adapters | Implement baseline rules | Store fixtures and serve API | Build against mocks | Build replay and key checks | Components consume the same schema |
| 6 to 10 | Connect real records | Connect assessor | Wire graph and endpoints | Replace mocks | Run vertical slice | Input reaches a visible assessment |
| 10 to 16 | Handle delays and failures | Add conflict and lifecycle rules | Add origins, dependencies, tasks | Evidence drawer and task flow | Exercise full scenario | Evidence-to-verification workflow works |
| 16 to 24 | Stabilise collection | Persistence, Markov, fusion and ranking experiments | Support model features and comparison API | Curves, graph detail, comparison view | Regression checks and bounded GNN experiment | Experiments are inspectable and labelled |
| 24 to 30 | Fix data defects | Fix reasoning defects | Fix integration and scale issues | Mobile, accessibility, explanations | Run acceptance/load checks; freeze features | Stable release candidate |
| 30 to 34 | Document source limits | Document assumptions | Verify clean startup | Polish demonstration path | Rehearse and record backup | Demo works without live internet |
| 34 to 36 | Support final checks | Support final checks | Support final checks | Support final checks | Submission and buffer | Submit reproducible package |

If the first vertical slice is not working by hour 10, reduce optional integration depth. Retain each advanced idea in the innovation registry, but label its actual implementation status. Feature freeze at hour 30 protects testing and presentation time.

## 5 Source discovery and acquisition

Choose a region because the necessary evidence is accessible, unless the challenge requires a particular geography. Public access does not guarantee that a feed supports local operational decisions.

| Resource | Role | Access status and caution | Fallback |
|---|---|---|---|
| [NWS API](https://www.weather.gov/documentation/services-web-api) | Structured warnings, forecasts, observations | Alert records were successfully fetched in this research session. Preserve warning times and references. | Saved permitted response |
| [USGS Water APIs](https://api.waterdata.usgs.gov/docs/ogcapi/) | Gauge observations and histories | Latest observations and a gauge-height filter were successfully fetched. Preserve units, quality status, and observation time. | Historical continuous series or saved response |
| [511 SF Bay](https://511.org/open-data/traffic) | Road events and closures | Token and request limits apply. Access has not been tested here. | Prepared road inventory and labelled reports |
| [IMD API reference](https://api.imd.gov.in/public/api_reference.html) | India weather observations and warnings | Documentation checked; individual integration and permissions need testing. | Permitted sample or selected bulletin |
| [NDMA SACHET](https://sachet.ndma.gov.in/) | India CAP-based warning dissemination | Portal documentation checked; supported feed and archive access need confirmation. | Recorded permitted warning |
| [NASA FIRMS API](https://firms.modaps.eosdis.nasa.gov/api/) | Fire detections for an additional hazard experiment | MAP_KEY setup and sensor/product limits apply. Detections are not precise current perimeters. | Historical sample with acquisition time |
| [Copernicus Rapid Mapping](https://mapping.emergency.copernicus.eu/about/rapid-mapping-manual/product-overview/) | Versioned disaster maps | Separate image acquisition, interpretation, and product delivery times. | One activation with successive products |
| [ReliefWeb API](https://apidoc.reliefweb.int/) | Narrative reports and bulletins | Current documentation requires a pre-approved appname. Underlying observations can predate publication. | Permitted report text |

Give each optional source a 30-minute access trial. If access remains unresolved, record the limitation and continue with a saved permitted payload or explicitly synthetic fixture. Do not make obtaining access to a new account critical to the demonstration.

Road and shelter inventories can be small prepared GeoJSON or CSV files. A facility directory establishes location; it does not establish available spaces. Manual observations are appropriate for the demo when their origin and synthetic status are visible.

### Source register

Record `source_id`, producer, publisher, base URL, access terms, credential reference, supported record types, geographic coverage, timestamp semantics, expected update pattern, collection interval, quota, historical availability, known dependencies, quality flags, and fallback fixture.

Expected update pattern must distinguish scheduled sensors from event-driven warnings. Track collector response separately from the time of the newest observation. A successful request containing unchanged old observations does not refresh those observations.

NWS recommends requesting new alerts no more frequently than every 30 seconds. Respect each source's current guidance and back off on throttling. Collector credentials stay on the backend. [NWS alert documentation](https://www.weather.gov/documentation/services-web-alerts)

## 6 Ingestion and reassessment pipeline

```mermaid
flowchart TD
    A[Official feeds and manual observations] --> B[Capture immutable raw records]
    B --> C[Normalise times properties units and geography]
    C --> D[Resolve assets origins and versions]
    D --> E[Persist claims and temporal relationships]
    E --> F[Assess evidence and current conditions]
    G[Timers relevant changes and feed health] --> F
    F --> H[Find affected decisions]
    H --> I[Generate verification tasks]
    F --> J[Publish assessment changes]
    I --> J
    J --> K[Map evidence drawer and replay]
    L[Reviewed verification outcomes] --> C
```

1. Capture the original payload, provider identifier, response metadata, and actual receipt time before parsing.
2. Validate timestamps, units, coordinate order, record type, and required identifiers. Preserve missing and inferred fields explicitly.
3. Extract individual claims. Capacity, operational status, and accessibility are separate properties.
4. Resolve assets using explicit IDs first. Use spatial/text matching only with recorded uncertainty.
5. Identify explicit origins, copies, corrections, cancellations, and revisions.
6. Persist evidence append-only; record assessments separately.
7. Reassess affected claims when evidence arrives, when time thresholds are crossed, or when relevant conditions/reporting health change.
8. Follow dependency relationships to decision requirements and update verification tasks.
9. Publish material changes with supporting records and explanations.

### Prioritisation during a surge

Prioritise consequential warnings and lifecycle messages, corrections and contradictions, new observations of critical assets, routine observations, and historical backfill. Within a replaceable measurement stream, the freshest observation can receive priority for current-state processing. Retain all raw records and protect delayed cancellations and independent contradictory evidence.

Idempotency keys should combine source and provider record/version identifiers where available. Repeated collection must not create duplicate claims, origin groups, or verification tasks. Save source cursors and pagination state. Quarantine malformed records with a reason; do not convert missing time into a fresh observation silently.

## 7 Working data schema

Separate immutable evidence, temporal relationships, derived assessments, and workflow tasks. This separation prevents a model score from overwriting the original report.

### Timestamp semantics

| Field | Meaning |
|---|---|
| `observed_at` | When the property was measured or directly observed; nullable |
| `observation_time_bounds` | Earliest/latest possible observation time when uncertain |
| `published_at` | When the source released the record; nullable |
| `received_at` | When the collector obtained the record |
| `claimed_valid_from` and `claimed_valid_to` | Applicable interval asserted by the source; not proof of truth |
| `expires_at` | Source information expiry; nullable |
| `recorded_at` | When the local record was persisted |
| `evaluated_at` | Time represented by an assessment |
| `known_from` and `known_to` | Knowledge interval of a version or relationship |

Use UTC for normalised storage and retain original offsets/text. Normalising to UTC does not correct a source's clock error. Record clock uncertainty and future-time anomalies. A warning's sent time is not automatically a physical observation time.

### Claim example

```json
{
  "schema_version": 1,
  "claim_id": "claim-road-001",
  "raw_record_id": "raw-inspection-001",
  "asset_id": "road-r12",
  "incident_id": "demo-flood-01",
  "property": "accessibility",
  "value": "open",
  "units": null,
  "qualifiers": {"direction": "eastbound", "section": "bridge approach"},
  "claim_kind": "observation",
  "observed_at": "2026-10-14T10:00:00+05:30",
  "published_at": "2026-10-14T10:05:00+05:30",
  "received_at": "2026-10-14T10:12:00+05:30",
  "claimed_valid_from": null,
  "claimed_valid_to": null,
  "expires_at": null,
  "source_id": "demo-transport-authority",
  "origin_id": "inspection-001",
  "supersedes": [],
  "time_basis": "source_explicit_observation",
  "location_basis": "prepared_demo_asset",
  "review_state": "accepted_for_demo",
  "data_mode": "replay",
  "synthetic": true
}
```

Null applicable endpoints do not establish permanent validity. Preserve scope and qualification text. Add numeric uncertainty, positional uncertainty, forecast issue/target times, and exact supporting text where the source provides them.

### Assessment example

```json
{
  "schema_version": 1,
  "assessment_id": "assessment-r12-025",
  "asset_id": "road-r12",
  "property": "accessibility",
  "evaluated_at": "2026-10-14T10:25:00+05:30",
  "flags": ["needs_reconfirmation"],
  "latest_report_observation_at": "2026-10-14T10:00:00+05:30",
  "last_accepted_observation_at": "2026-10-14T10:00:00+05:30",
  "observation_age_seconds": 1500,
  "observation_to_receipt_seconds": 720,
  "independent_origin_count": 1,
  "reason_codes": ["RELEVANT_CHANGE_AFTER_OBSERVATION"],
  "supporting_claim_ids": ["claim-road-001"],
  "trigger_event_ids": ["river-rise-001"],
  "affected_decision_ids": ["access-shelter-a"],
  "rule_version": "rules-v1",
  "model_version": null,
  "probability_current_state": null,
  "calibration_status": "not_applicable_rule_assessment"
}
```

Latest report and last accepted observation can differ. An unreviewed newer report can introduce uncertainty without becoming accepted evidence. Flags are composable: a claim may be ageing, contested, and affected by a reporting gap simultaneously.

### v2.1 correction: names used by the implemented database

| v2.0 name here | Implemented as | Why |
|---|---|---|
| `assets` (roads, shelters, gauges) | `core.entities` (+ `core.entity_aliases`) | "assets" also meant source files; files are now `core.data_assets` |
| `observed_at` | `observed_start`, `observed_end`, `observed_time_quality` | intervals and unknown time must be representable |
| `published_at` | `issued_at` (+ `source_updated_at` for revisions) | source issue vs revision time |
| `received_at`, `recorded_at` | `ingested_at` (server-assigned) and `raw.objects.received_at` | one trusted local receipt time; never client-set |
| `claimed_valid_from/to` | `valid_from`, `valid_to` | same meaning |
| `expires_at` | `expires_at` | kept: expiry is a lifecycle fact, not an all-clear |
| `known_from/known_to` | same, on `core.record_links` and `analysis.relations` | replay filters by when the system knew |
| `data_mode: replay`, `synthetic: true` | input `data_mode` (live/archive/synthetic) + output `processing_mode` (six values) | replay is a way of reading, not a kind of data |
| `relationships` | `analysis.relations` between typed `analysis.nodes` | integrity-checked node kinds |
| claim `review_state` | derived from `analysis.review_events` | claims are immutable |
| `sources` | `core.organizations` + `core.datasets` (publisher vs producer) + `raw.collector_configs` | |
| model tables | `ml.*` (targets, features, snapshots, labels, runs, metrics, predictions) | |

### Storage contract

| Collection or table | Required content |
|---|---|
| `sources` | Producer, access, update pattern, quota, reliability context |
| `raw_records` | Original payload, provider ID/version, receipt time, hash |
| `assets` | Stable ID, type, geometry, criticality, property inventory |
| `claims` | Property assertions, times, source/origin, scope, review state |
| `relationships` | Typed endpoints, applicability, knowledge time, rule/evidence |
| `assessments` | Evaluation time, flags, reasons, support, rule/model version |
| `verification_tasks` | Missing evidence, priority, assignment, due time, outcome |
| `collection_events` | Attempt, response, parser result, latest observation time |
| `review_events` | Reviewer action, rationale, reviewed evidence, timestamp |

Keep meaningful versions. A mutable convenience view can expose current assessments while historical records remain available for replay.

## 8 Temporal evidence and dependency graph

Use source, claim, asset, change observation, decision requirement, and verification task nodes. A relational relationship table is sufficient for the initial implementation.

| Relationship | Example | Rule |
|---|---|---|
| `ABOUT` | Road observation to road R12 | Explicit ID or reviewed entity match |
| `DERIVED_FROM` | News copy to original inspection | Explicit citation or recorded inference |
| `SUPERSEDES` | Applicable update to earlier message | Provider version/reference semantics |
| `SUPPORTS` | Independent observation to comparable claim | Compatible property, scope, time |
| `CONTRADICTS` | Incompatible assertions | Comparable overlapping applicability; uncertainty retained |
| `MAY_AFFECT` | Relevant river rise to road R12 | Domain relationship; proximity alone is insufficient |
| `DEPENDS_ON` | Shelter-access assessment to road accessibility | Defined decision requirement |
| `VERIFIES` | New inspection to verification task | Correct asset/property and useful observation time |

```json
{
  "relationship_id": "rel-017",
  "from_id": "access-shelter-a",
  "to_id": "road-r12-accessibility",
  "type": "DEPENDS_ON",
  "known_from": "2026-10-14T09:00:00+05:30",
  "known_to": null,
  "applicable_from": null,
  "applicable_to": null,
  "basis": "prepared_demo_access_requirement",
  "relationship_confidence": null,
  "rule_version": "dependencies-v1"
}
```

Three graph queries are essential: trace shared origins, identify assets affected by a relevant change, and find decisions depending on uncertain properties. Apply typed rules, avoid amplifying an event around cycles, and retain an explanation path.

Example output: “Access to Shelter A needs reconfirmation because Road R12 has no observation after the relevant river rise. Shelter capacity is separately supported by a recent count.”

Reassessment is not automatic invalidation. A river rise may trigger a road inspection without establishing closure. Road uncertainty does not erase a shelter address or capacity count.

For replay, filter relationships by when they became known, not only by applicable time. Do not introduce future origin links or later reliability labels into earlier assessments.

## 9 Freshness persistence and current state

### Age of Information

For an asset and property at time t, receiver age is t minus the newest observation timestamp among the relevant updates already received. Older late arrivals do not reset it. Delivery resets age to the delivered observation's existing age, usually not zero. [Age of Information survey](https://arxiv.org/html/2007.08564)

An observation at 10:00, published at 10:05, received at 10:12, and viewed at 10:20 has observation age 20 minutes, observation-to-receipt delay 12 minutes, and time since receipt 8 minutes. Source age may be unknown if the producer's newest observation is not exposed.

Use age per asset and property. A capacity update does not refresh access. Show age uncertainty when the observation time is a range; show publication age explicitly when observation time is unknown.

### Persistence model

For a condition known at observation time, a survival function estimates the probability of no first material change by elapsed time tau:

$$S(\tau \mid x) = \exp\left(-\int_0^\tau \lambda(u \mid x)\,du\right).$$

Start with configurable property-specific parameters and relevant condition signals. A deterministic freshness index or assumed persistence curve must be labelled accordingly. It is not a calibrated probability of current truth.

Historical change time is often interval-censored: verified open at 10:00 and verified closed at 10:30 bounds the change between those observations. Retain that interval. [Lifelines censoring documentation](https://lifelines.readthedocs.io/en/latest/Survival%20analysis%20with%20lifelines.html)

### Markov comparison

For constant rates a from open to closed and b from closed to open, given an initially known open state:

$$P(X_\tau = \mathrm{open} \mid X_0 = \mathrm{open}) = \frac{b}{a+b} + \frac{a}{a+b} e^{-(a+b)\tau}.$$

This estimates current state allowing reversals; survival estimates uninterrupted persistence. Retain both interpretations. A long-run base rate is useful only while the transition model remains applicable. If conditions change, use piecewise or time-varying transitions rather than applying new rates to the entire past interval. Include observation error when the initial report is uncertain.

### Age violation and coverage

For a defined stream, measure the fraction of a stated evaluation interval spent above a configured age threshold. At layer level, use a defined asset inventory and weights; show unobserved assets separately. Report selected-asset age curves, median and upper-percentile age, critical coverage gaps, and disagreement counts. Updating one asset must not reset the layer.

## 10 Reliability fusion and conflict handling

Assess authority, competence for the property, observation method, source independence, timeliness, and historical performance separately. Update reliability only from temporally aligned adjudicated outcomes. A correct old report is not an error because the world changed later.

### Coherent experimental inference

Use one primary inferential model for current-state estimates. A Bayesian prototype can represent source errors and shared observation origins. Repeated publications from one original inspection must not contribute independent likelihoods. Priors and likelihoods estimated from demonstration fixtures remain assumptions.

Subjective logic is an optional representation of belief b, disbelief d, uncertainty u, and base rate a, satisfying b + d + u = 1. Its projected probability is b + a u. A scalar probability alone cannot uniquely determine these components. If the interface shows them, retain a defined mapping and evidence-strength assumptions. [Subjective Logic tutorial](https://www.auai.org/uai2016/tutorials_pres/subj_logic.pdf)

A Dempster-Shafer conflict diagnostic can compare assigned belief masses. It depends on those assignments and is not a universal measured probability of contradiction. Keep conflict visible rather than using an opaque fusion rule to choose a confident winner.

### Comparability checks

1. Same asset and property, including road direction and section.
2. Comparable geographic scope and measurement definitions.
3. Overlapping claimed applicability, or an explicitly uncertain comparison.
4. Incompatible values beyond tolerances and measurement uncertainty.
5. No applicable supersession relationship that already explains the difference.

Classify direct contradiction, possible state change, numerical discrepancy, spatial mismatch, semantic mismatch, supersession, or unresolved comparison. “Shelter open” and “shelter full” are compatible. Opposite instantaneous observations at different times may describe change; do not manufacture an overlapping validity interval.

An expired CAP information interval is a lifecycle fact, not proof that the hazard ended. Preserve official instructions and applicable updates/cancellations independently of freshness experiments. [CAP 1.2](https://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html)

Use explicit requirements to assess a decision. Avoid a universal trust percentage or a ratio of unrelated change and refresh units. A critical missing prerequisite must remain visible even when many other assets have recent information.

## 11 Advanced graph innovation

| Experiment | Input | Output | Evaluation | Interpretation limit |
|---|---|---|---|---|
| Graph-derived statistical features | Claim age, origins, contradictions, relevant changes, dependent decisions | Persistence or change-risk estimate | Held-out replay scenarios versus rules | Prepared dependencies are assumptions |
| Probabilistic graphical model | Hidden asset state, observation-error model, shared evidence origins | Current-state distribution | Calibration and consequential-error checks | Results depend on model structure and likelihoods |
| Temporal graph neural network | Timestamped graph events and labelled horizons | Probability of material change within a defined horizon | Incident/scenario holdout and graph ablation | Tiny synthetic data demonstrate mechanics only |
| Communication freshness analysis | Producer, collector, server, client delivery events | Age/delay at each observable stage | Injected transport delays and outages | Timeliness does not establish correctness |

For a temporal GNN, define the prediction target before choosing architecture. Use event sequences with relation types, property values, age, quality metadata, and relevant condition signals. A survival or classification head must match the selected target. Source lifecycle should remain governed by explicit semantics.

C and E timebox the learning experiment after integration. Use training, validation, and holdout scenario groups. Prevent future edges, revised source scores, and duplicate origins from leaking across splits. Compare against rules and graph-derived features. Report experiment status, sample size, targets, and failure cases. If training is incomplete, show the architecture and planned evaluation without fabricated predictions.

Temporal Graph Networks model sequences of timed graph events. Relational GCNs model multiple relation types. Their original benchmarks do not establish performance on disaster freshness. [TGN paper](https://arxiv.org/abs/2006.10637), [R-GCN paper](https://arxiv.org/abs/1703.06103)

## 12 Verification policy and task schema

Rank collection and verification actions by expected improvement in an important decision after the result arrives. Include uncertainty, consequence, probability of useful independent evidence, dependent decisions, expected delay, cost, and feasibility.

A feed poll may cover many assets. A field inspection may involve travel and access constraints. Avoid counting the same expected benefit repeatedly across correlated tasks. Keep a baseline collection schedule for essential sources, supplemented by relevant-change triggers and quota-aware scheduling.

Compare oldest-first, decision-impact ranking, and a Whittle-inspired experiment. The survey's slotted-link index is:

$$C_i(\Delta_i) = \frac{w_i p_i}{2}\Delta_i\left(\Delta_i + \frac{2}{p_i} - 1\right).$$

In its original model, p is a model-specific transmission-success probability. Reinterpreting it as the chance of obtaining useful fresh evidence changes the problem. Label that adaptation as a heuristic; evaluate it under action delays, costs, quotas, and shared coverage. Do not claim proven optimality. [AoI survey scheduling section](https://arxiv.org/html/2007.08564)

```json
{
  "task_id": "verify-r12-001",
  "asset_id": "road-r12",
  "property": "accessibility",
  "required_observation": "Inspect the eastbound bridge approach after the river rise",
  "reason_codes": ["CRITICAL_DEPENDENCY_NEEDS_RECONFIRMATION"],
  "affected_decision_ids": ["access-shelter-a"],
  "priority_policy": "decision_impact_v1",
  "priority_rank": 1,
  "status": "proposed",
  "assigned_role": null,
  "created_at": "2026-10-14T10:20:00+05:30",
  "desired_observation_after": "2026-10-14T10:18:00+05:30",
  "expected_result_delay_seconds": null,
  "outcome_claim_ids": []
}
```

Use proposed, assigned, in progress, submitted, reviewed, resolved, and cancelled states. Acknowledgement is not resolution. Resolve a task only when reviewed evidence addresses the property and timing requirement, or a reviewer documents another applicable resolution. Automatic task creation is internal; external dispatch and public instructions follow configured organisational procedures.

## 13 Backend API and component handoffs

| Endpoint | Consumer | Contract |
|---|---|---|
| `GET /assets?as_of=...&mode=...` (v2.1: name it `/entities`) | Overview | Stable asset IDs, geometry, assessments, mode, evaluation time |
| `GET /assets/{id}/evidence` | Why drawer | Claims, times, origins, revisions, comparison relationships |
| `GET /layers/{id}/summary` | Layer detail | Defined inventory, coverage, age distribution, conflicts |
| `GET /sources/health` | Source panel | Collector result, expected update pattern, observation age |
| `GET /verification-tasks` | Operations | Tasks, rank, reason, dependencies, status |
| `POST /observations` | Field/facility input | Validate and preserve observation; return review state |
| `POST /reviews` | Authorised reviewer | Evidence-linked decision and rationale |
| `POST /replay/advance` | Replay controls | Advance isolated scenario clock; return changed assessments |
| `GET /experiments/comparison` | Analyst | Method assumptions, outputs, metrics, experiment status |

Every response should include schema version, mode, server time, evaluation time, and relevant data cutoffs. Distinguish an empty result from an error or stale cached result. Return structured validation errors. Restrict reviewer and source-administration actions in a deployed prototype.

Use shared JSON fixtures for contracts. D must not calculate freshness independently from B's output. C exposes the evidence needed to inspect B's conclusions. A provides source metadata needed to interpret timestamp and quality fields.

For replay, “known at time T” uses only records and relationships available by T. A separate retrospective reconstruction may use later evidence to label earlier conditions, but must remain clearly identified. Preserve assessment/model versions when reproducing historical system beliefs.

## 14 Interface design and visualisation priorities

Allocate a dedicated owner to interface work throughout the event. Build with fixture responses immediately. The primary task is to let readers inspect evidence and understand what needs checking.

### Screen structure

| Surface | Primary question | Required elements |
|---|---|---|
| Situation overview | Which important assessments lack sufficient support? | Map, separate hazard/evidence layers, critical gaps, selected asset, verification summary |
| Layer detail | Where is evidence ageing or missing? | Defined coverage inventory, age distribution, selected-stream sawtooth, reporting health, conflicts |
| Why drawer | Why does the system give this assessment? | Original records, observation/arrival timeline, origin groups, comparison classification, relevant-change path |
| Verification queue | What observation would help next? | Ranked task, required property/time, affected decisions, assignment and review state |
| Analyst comparison | How do methods differ on the same evidence? | Model assumptions, outputs, baseline comparison, labelled evaluation results |

### Conceptual desktop arrangement

```text
Incident and region     Live or Replay     Evaluation time     Client sync

Navigation              Main view                       Selected detail
Overview                 Hazard or evidence map          Asset assessment
Layers                   Coverage and critical gaps      Observation age
Verification             Dependency neighbourhood         Why and next check
Sources                                                   Evidence records
Experiments

Replay timeline with observation and arrival events
```

On a phone, place status and reason first, then map/list, then expandable evidence. Keep task actions visible without hover. Keyboard access, text alternatives, and touch-friendly controls are part of completion.

### Required visual encodings

- Separate danger from information quality. Hazard extent, evidence age, disagreement, and missing coverage need distinguishable encodings.
- Show ageing with hatching and labels; retain legibility of critical restrictions. Avoid making old information disappear through excessive fading.
- Display observation age, delivery delay, and client sync age separately.
- Use sawtooths for a selected stream or asset/property; incoming observations drop to their delivered age, not necessarily zero.
- Put both sides of a comparable disagreement next to each other, with scope and times.
- Show a focused dependency neighbourhood rather than an unreadable whole graph.
- Mark relevant condition changes on persistence curves. Label assumed or uncalibrated model output.
- Show independent origins and copied publications separately. If origin matching is uncertain, expose that uncertainty.
- Distinguish observed evidence, current estimates, and forecast output. A forward-time model projection must not look like a historical replay.
- Show current verification status and what evidence would resolve the uncertainty.

The key interaction is selecting an uncertain road, inspecting why it needs checking, following the shelter-access dependency, and creating or opening the verification task. All three surfaces should use the same selected asset and assessment version.

## 15 Readers inputs outputs and automations

| Reader | Input | Output and actions |
|---|---|---|
| Data operator | Source configuration and collection fixes | Collection failures, parsing errors, quotas, latest observation time |
| Shelter manager | Timestamped capacity and operational updates | Facility assessment, count age, pending verification |
| Responder | Located direct observations and task outcomes | Priority assets, evidence, assigned tasks |
| Analyst or reviewer | Identity resolution, evidence adjudication, labels | Replay, origins, model assumptions, comparisons, exports |
| Public reader | Optional report and watched places | Plain status, reason, authoritative instructions, sync age |

Public reports initially enter review. Distinguish “changed since observation” from “original report was wrong.” Do not update source reliability merely because an unreviewed user selected a feedback button.

| Trigger | Automatic action | Result |
|---|---|---|
| Scheduled collection | Fetch within source limits; preserve response | Raw records and collector health |
| New accepted record | Normalise, link, assess affected properties | Versioned assessment |
| Age threshold or scheduled reevaluation | Reassess without pretending new evidence exists | Ageing flag and explanation |
| Relevant condition change | Traverse applicable dependencies | Targeted reassessment and tasks |
| Comparable disagreement | Preserve both records | Contested/unresolved flag |
| Explicit update or cancellation | Apply source lifecycle semantics | Version chain and applicable status |
| Expected updates missing | Distinguish upstream gap from collector failure | Degraded reporting indicator |
| Reviewed verification result | Add evidence and reevaluate requirements | Updated assessment and task state |
| Client disconnect | Preserve snapshot and advance displayed age | Visible offline/degraded state |

Group related changes to reduce alert fatigue. Use hysteresis for noisy derived indicators, but expose consequential new warnings and conflicts promptly. Watch preferences and external notification channels need explicit product configuration; prototype buttons should not imply messages were sent if only local state changed.

## 16 Replay scenario and expected outcomes

Use fictional road/shelter observations and explicitly prepared dependencies. Real source payloads can test adapters separately. The scenario demonstrates behaviour; it is not ground truth for an actual locality.

| Event | Observed or applicable time | Receipt time | Expected result |
|---|---|---|---|
| Road R12 inspection reports open | 10:00 | 10:04 | Show four-minute delivered age |
| Shelter manager reports 82 spaces | 10:05 | 10:06 | Capacity and road access remain distinct |
| Relevant river-rise event | 10:18 | 10:20 | Earlier road evidence needs reconfirmation; shelter-access requirement affected |
| Three publications copy original inspection | 10:00 underlying observation | 10:22 | Preserve original age and one observation origin |
| Field observer reports blocked | 10:25 | 10:27 | No knowledge before 10:27; assess change/disagreement using scope and applicable times |
| Demo authority assertion says open for an explicit overlapping interval | 10:24 to 10:29 | 10:28 | Comparable incompatible assertion becomes contested |
| Authority closure update replaces earlier bulletin | 10:30 applicable | 10:32 | Apply lifecycle; preserve disagreement history |
| New facility count reports 18 spaces | 10:34 | 10:35 | Refresh capacity only |
| Expected gauge observation missing | Scheduled observation | Injected failure | Show reporting gap without claiming stable water |
| Client loses server connection | 10:40 | Client event | Cached assessment ages visibly |

At every step, assert flags, evidence cutoffs, origins, affected decisions, and task state. Distinguish observation time, receipt time, and physical change time. An overlapping applicable interval in this fixture is explicit; do not invent such an interval for a real instantaneous observation.

Keep the clock injectable. Tests must advance simulated time rather than sleep. The same event files should drive backend checks, interface fixtures, and the final demonstration.

## 17 Testing evaluation and release gates

### Acceptance tests

| ID | Test | Required result |
|---|---|---|
| T01 | Delayed observation | Correct existing age on receipt |
| T02 | Older report arrives late | Newer current observation is not replaced |
| T03 | Repeated copies | No unjustified independent support increase |
| T04 | Single asset update | Other assets/properties retain their ages |
| T05 | Relevant change | Applicable dependencies reassessed |
| T06 | Irrelevant change | Unrelated properties unchanged |
| T07 | Overlapping incompatible assertions | Both records and conflict reason visible |
| T08 | Different observation times | Change distinguished from direct contradiction |
| T09 | Delayed lifecycle message | Cancellation/correction still processed |
| T10 | Duplicate retry | No duplicate claim or task |
| T11 | Old data from responsive endpoint | Collector success does not refresh observations |
| T12 | Scheduled observation gap | Gap exposed using expected pattern |
| T13 | Earlier replay cutoff | Future records, links, and labels excluded |
| T14 | Manual report | Preserved and routed to review |
| T15 | Missing/future time or malformed payload | Explicit quality state or quarantine |
| T16 | Units and coordinates | Correct conversion and scope |
| T17 | Graph cycle | No repeated amplification or duplicate task |
| T18 | Client offline | Snapshot age and sync state visible |
| T19 | Reviewed result | Correct requirement and task resolution |
| T20 | Experimental output | Assumptions and status visible; baseline unaffected |

Test explanations as well as flags. Validate JSON contracts, parser behaviour, reason codes, dependency paths, and interface selection coherence. Run one integration test from raw input through visible assessment and task output.

### Evaluation measures

| Measure | Required reporting |
|---|---|
| Incorrect-current rate | Incorrect or obsolete items presented as current divided by current-labelled items; show denominator |
| Useful assessment coverage | Fraction of defined requirements assessed, alongside abstentions |
| Conflict precision and recall | Adjudicated comparable disagreements; separate change-as-conflict errors |
| Age violations | Property/asset scope, threshold, evaluation interval, unknown coverage |
| Duplicate invariance | Support/assessment changes under repeated copies |
| Dependency accuracy | Correctly affected and incorrectly affected decisions |
| Detection and processing delay | Known change intervals and system receipt-to-output latency separately |
| Probability quality | Reliability diagrams and Brier/log loss when suitable labels exist |
| Verification utility | Resolved consequential gaps per action cost and delay in replay |
| Reader comprehension | Ability to distinguish danger, old evidence, conflict, and missing coverage |

Synthetic acceptance checks establish specified behaviour, not real-world accuracy. Later maps or authoritative updates are evidence for retrospective labels, but may not establish exact change times. Keep uncertain labels and interval censoring.

Adaptive conformal methods concern prediction-set coverage; they do not automatically calibrate probabilities or guarantee each incident's output. Delayed labels and distribution shifts must be evaluated. [Adaptive Conformal Inference](https://arxiv.org/abs/2106.00170)

### Load and user checks

Use a proposed load fixture of 100 assets and 10,000 events. Measure processing latency, replay duration, memory, retries, and candidate comparison count on the actual demo machine. A one-second assessment update is an example target to select, not a measured result.

Ask several independent readers to identify the oldest critical observation, explain a conflict, distinguish capacity from access, find the original source, and create a verification task. Record errors and fix labels/navigation.

Release only when critical correctness cases pass, clean startup succeeds, source failures have visible states, mode labels are clear, and a recorded fallback demonstration is available.

## 18 Scalability deployment and reproducibility

Use one backend service, a familiar database, background collection/reassessment, and a thin client. PostgreSQL supports a shared deployment; SQLite is acceptable for a small local prototype. Add specialised graph or streaming infrastructure only when a demonstrated requirement justifies it.

Index asset ID, property, observation time, receipt time, source/origin, and relationship endpoints. Use candidate matching rather than comparing every claim with every other claim. Traverse the affected dependency neighbourhood. Preserve raw records, assessment versions, and rule configuration.

Separate collector, normaliser, assessor, dependency processor, and task generator through functions/contracts so they can later become workers. Batch collection, cache centrally, enforce quotas, and use bounded retries/backoff. Protect meaningful lifecycle processing from ordinary backlogs.

Maintain one reproducible startup path and pinned dependencies. Provide environment-variable examples without credentials. Keep a local replay mode that requires no external accounts. Export portable JSON/GeoJSON fixtures and scenario configuration.

Suggested repository divisions:

```text
db/                migrations, fixtures, DB tests, scripts (implemented; see docs/database)
contracts/         JSON schemas and reason codes
data/adapters/     Provider-specific collection and normalisation
data/fixtures/     Permitted samples and labelled scenarios
backend/          Storage and API
engine/           Freshness lifecycle comparability and fusion
graph/            Origins dependencies and affected-decision queries
experiments/      Model and scheduling comparisons
frontend/         Overview layer detail evidence and task views
tests/            Unit contract replay integration and load checks
docs/             Startup assumptions source register and results
```

The structure is a proposal, not a created repository. Keep outputs traceable to data cutoff, rule/model version, source quality, and experiment mode. Logs should identify failures without exposing credentials or unnecessary reporter personal information.

## 19 Task backlog and handoff checklist

| Task | Owner | Acceptance evidence |
|---|---|---|
| Freeze claim/assessment schema and IDs | C with E | Shared examples validate |
| Record sources and access trials | A | Source register and actual responses |
| Create incident inventory and event sequence | E with C | Asset IDs and expected outcomes |
| Preserve and normalise source records | A | Delay, units, lifecycle, duplicate checks |
| Implement baseline assessment | B | Time-controlled property checks |
| Implement provenance and dependencies | C | Duplicate and affected-decision tests |
| Serve fixture and live API responses | C | Contract and end-to-end checks |
| Build overview, detail, why drawer, tasks | D | Shared selection and evidence paths |
| Add persistence and Markov comparison | B | Assumptions and distinct targets displayed |
| Add fusion and conflict diagnostics | B with C | Coherent definitions and copy invariance |
| Compare scheduling policies | B with E | Same replay and resource constraints |
| Run graph-learning experiment | E with C | Status, labels, holdout, baseline report |
| Add curves, graph detail, model comparisons | D | Outputs remain legible and labelled |
| Test integration and release | All with E | Acceptance results and clean startup |
| Prepare demonstration and backup | E with D | Rehearsed path and recording |

For every handoff provide: input example, output example, schema/version, reason codes or error cases, a runnable check, and unresolved assumptions. A component is ready for integration when another member can consume its output without interpreting undocumented fields.

### First two hours

1. Agree on one decision workflow and one region.
2. Assign owners and choose the familiar stack.
3. Check two real sources and save permitted samples.
4. Freeze asset IDs, property definitions, timestamps, and API examples.
5. Write the replay sequence and expected outcomes.
6. Define three main screens and shared selection behaviour.
7. Start all workstreams against those fixtures.

### Final submission package

- Runnable application and a clean startup guide.
- Replay scenario and permitted source samples.
- Source register, assumptions, schema, and reason codes.
- Test and measured performance report with denominators.
- Innovation registry distinguishing running experiments from research designs.
- Short demonstration recording and screenshots.
- Explicit description of live, recorded, and synthetic content.

## 20 Demonstration and innovation evidence

Use a three-minute scenario: inspect a delayed road report, advance time through a relevant change, expose copies, inspect a comparable disagreement, follow the shelter-access dependency, open the verification task, and apply an applicable update. Explain capacity separately from access.

Innovation should be demonstrated through observable behaviour: targeted graph reassessment, provenance-aware support, explicit delivery-age visualisation, decision-based verification, and inspectable model comparisons. Keep theory, prototype mechanics, and validated performance distinct.

Compare methods on the same replay, same knowledge cutoff, and same action budget. Show the transparent baseline beside experimental output. Use whole incident/scenario holdouts where possible. Do not interpret successful fixture checks as a calibrated disaster probability.

The temporal graph experiment must earn its complexity against rules and graph-derived features. Temporal Graph Benchmark research reports variable model performance and strong simple baselines on some tasks. [Temporal Graph Benchmark](https://arxiv.org/abs/2307.01026)

For future validation, CrisisFACTS 2023 includes useful, poor, redundant, and lagged fact ratings. It is relevant to evidence extraction and stale summaries, while additional asset-state labels are still needed. [CrisisFACTS overview](https://trec.nist.gov/pubs/trec32/papers/Overview_crisis.pdf)

## 21 Research and implementation resources

### Standards and provenance

- [CAP 1.2](https://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html): alert identity, timing, geography, update/cancellation semantics.
- [OGC SensorThings 1.1](https://docs.ogc.org/is/18-088/18-088.html): phenomenon time, result time, quality, validity intervals.
- [W3C PROV-O](https://www.w3.org/TR/prov-o/): derivation, primary source, quotation, revision, responsible agents.
- [OGC STAC](https://www.ogc.org/standards/stac/): temporal/spatial metadata for imagery and other assets.
- [Monty correlation documentation](https://ifrcgo.org/monty-stac-extension/model/stac-api/correlation_algorithms/): disaster event/hazard/impact relationships. Its current documentation warns that correlation IDs are not universal cross-source join keys.

### Methods

- [Age of Information survey](https://arxiv.org/html/2007.08564): delivered age, nonlinear costs, scheduling, and signal-aware sampling; assumptions vary by result.
- [Age of Incorrect Information](https://arxiv.org/abs/2012.13214): correctness-sensitive timeliness; useful for retrospective or expected-loss objectives.
- [Source dependence in truth discovery](https://lunadong.com/publication/dependence_vldb.pdf): avoiding inflated support from copied evidence.
- [On the Discovery of Evolving Truth](https://researchconnect.buffalo.edu/en/publications/on-the-discovery-of-evolving-truth/): incremental truth/source estimation under changing data.
- [Bayesian Online Changepoint Detection](https://arxiv.org/abs/0710.3742): sequential regime-change modelling; choice of observation model matters.
- [Stanford probabilistic graphical-model notes](https://ermongroup.github.io/cs228-notes/): representation and inference with explicit dependencies.
- [Subjective Logic tutorial](https://www.auai.org/uai2016/tutorials_pres/subj_logic.pdf): evidence mass, uncertainty, base rates, and fusion operators.
- [Temporal Graph Networks](https://arxiv.org/abs/2006.10637): learning from dynamic graph events.
- [Relational GCNs](https://arxiv.org/abs/1703.06103): learning over multiple relationship types.
- [Calibration of neural networks](https://proceedings.mlr.press/v70/guo17a): post-processing probability calibration.
- [Conformal prediction introduction](https://arxiv.org/abs/2107.07511): prediction sets and assumptions; ordinary guarantees should not be carried into dependent disaster streams unexamined.
- [Adaptive Conformal Inference](https://arxiv.org/abs/2106.00170): coverage-frequency adaptation under distribution shift.

### Data and evaluation

- [NWS API](https://www.weather.gov/documentation/services-web-api) and [alert guidance](https://www.weather.gov/documentation/services-web-alerts).
- [USGS Water APIs](https://api.waterdata.usgs.gov/) and [migration documentation](https://api.waterdata.usgs.gov/docs/ogcapi/migration/).
- [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/) and [API](https://firms.modaps.eosdis.nasa.gov/api/).
- [Copernicus Rapid Mapping](https://mapping.emergency.copernicus.eu/about/rapid-mapping-manual/product-overview/).
- [ReliefWeb API](https://apidoc.reliefweb.int/), [GDACS API](https://www.gdacs.org/gdacsapi/swagger/index.html), and [511 traffic resources](https://511.org/open-data/traffic).
- [IMD APIs](https://api.imd.gov.in/public/api_reference.html), [SACHET](https://sachet.ndma.gov.in/), and [FSI fire dashboard](https://fsiforestfire.gov.in/Home/).
- [HumAID](https://crisisnlp.qcri.org/humaid_dataset) and [CrisisMMD](https://crisisnlp.qcri.org/crisismmd): humanitarian/informativeness/damage labels rather than complete asset-validity lifetimes.
- [CrisisFACTS data](https://trec.nist.gov/data/crisis.html) and [2023 overview](https://trec.nist.gov/pubs/trec32/papers/Overview_crisis.pdf).
- [NIST AI RMF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf): contextual evaluation, validity, reliability, monitoring, and consequential failures.

### Engineering

- [PostGIS](https://postgis.net/documentation/) and [PostgreSQL range types](https://www.postgresql.org/docs/current/rangetypes.html).
- [FastAPI](https://fastapi.tiangolo.com/) and [Pydantic](https://docs.pydantic.dev/latest/).
- [GeoPandas](https://geopandas.org/en/stable/docs.html) and [Shapely](https://shapely.readthedocs.io/en/stable/).
- [MapLibre](https://maplibre.org/maplibre-gl-js/docs/).
- [Scikit-learn calibration](https://scikit-learn.org/stable/modules/calibration.html), [Lifelines](https://lifelines.readthedocs.io/), and [River ADWIN](https://riverml.xyz/latest/api/drift/ADWIN/).

Verify current feed access, quotas, licences, and timestamp semantics during the source trial. Product availability and source documentation are not evidence that local disaster conditions are known accurately.
