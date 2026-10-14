> Copied verbatim from the handoff bundle (14 Oct 2026). Database design that follows it: [../database/README.md](../database/README.md).

# Predictive component and schema review

**Date:** 14 October 2026  
**Purpose:** Incorporate the team's incident/tensor hypothesis and revised record catalogue into the Disaster Information Trust System.  
**Scope:** Analytical design and proposed implementation contracts. No application repository, database migration, or trained model has been inspected or executed in this review.

## 1 Recommended direction

Adopt the dataset/entity/versioned-record catalogue as the canonical store. Keep tensors as derived, versioned model inputs. Use explicit geography for location filtering, semantic embeddings for content retrieval, and typed graphs for evidence and operational dependencies.

The first predictive demonstration should use whichever genuinely temporal dataset is ready. A public NOAA DART station file has now been downloaded and structurally checked, making the 2011 Tohoku DART measurements a concrete first candidate. Final damage assessments, missing geometries, and dataset inventories remain useful context, but do not establish how reports evolved over time.

Begin with a measurement forecast and an explained freshness-risk assessment. A calibrated probability that a report still describes reality is a separate target requiring defensible labels. Do not present a forecasting model's confidence as source reliability or claim validity.

The earlier road/shelter replay can remain a separate application/security fixture. Do not connect its fictional assets to Tohoku observations as though they represent validated physical dependencies.

## 2 What the two supplied analyses establish

The first note explicitly leaves incident locations, hazards, data alignment, geographical representation, targets, labels, and loss functions undecided. That caution should remain in the implementation plan.

The second note reports inspections of USFS fire attributes, Eaton damage inspections, a revised earthquake catalogue, and a DART file inventory. The original underlying files are not included in this turn; their stated counts and limitations are team-reported findings, not independently verified here.

| Reported dataset state | Suitable use | Unsupported use |
|---|---|---|
| USFS export has missing shapes | Attribute catalogue and data-quality view | Perimeter intersection or progression without geometry |
| Eaton DINS has damage categories but no observation times | Damage-outcome context and undated inspection view | Hourly damage evolution or report-staleness training |
| Earthquake occurrence times precede later catalogue updates | Retrospective incident context and revision-aware storage | Assuming latest values were available during the 2011 emergency |
| DART upload is an inventory | Dataset and file registration | Training on measurements not yet downloaded |
| Actual timestamped DART measurements | Irregular time-series forecasting and missing-data experiments | Local evacuation or coastal impact claims without additional modelling |

Preserve occurrence, observation, revision, historical public availability, and local ingestion as distinct concepts. USGS documents event time and record update time separately. [USGS GeoJSON format](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)

## 3 Independently checked temporal candidate

Source: [NOAA DART station 21418 measurement file](https://www.ngdc.noaa.gov/hazard/data/DART/20110311_honshu/dart21418_20110301to20110320_meter.txt), linked from the [NOAA Tohoku DART page](https://www.ngdc.noaa.gov/hazard/dart/2011honshu_dart.html).

Structural inspection on 14 October 2026 found:

| Check | Result |
|---|---|
| Download size | 376,875 bytes |
| Parsed rows | 5,025 |
| Rows failing the timestamp/raw-value parsing check | 0 |
| First observation | 2011-03-01 00:00 UTC |
| Last observation | 2011-03-20 00:00 UTC |
| Fields per row | 11 |
| Adjacent intervals | 15, 30, 45, 60, and 900 seconds |
| Most common intervals | 60 seconds and 900 seconds |
| Per-observation publication/receipt timestamps | Not present in this file |
| SHA256 | `137061048c0d92b459f9e4ce865193bddf063309841e1876070a63bf3a269333` |

The NOAA page describes calendar/time fields, raw observations, fitted tide, and residuals in meters of water column. Preserve the extra field and verify its meaning rather than inventing an interpretation. Successful parsing is not a scientific quality assessment or proof that a model can predict this event.

### Confirmed preprocessing issue

The [station 21418 tidal-analysis report](https://www.ngdc.noaa.gov/hazard/data/DART/20110311_honshu/21418_20090709to20110713_tides.txt) describes a fitting dataset extending through 13 July 2011, after the March event. Its log also records later processing.

Accordingly:

- Keep the published fit and residuals available for explicitly retrospective analysis.
- Exclude them from the default causal feature set.
- If a tide-adjusted predictor is needed, fit an appropriate baseline on historical training/prefix data only and store its fit cutoff.
- Do not assume raw archived observation time establishes actual emergency-time delivery or public availability.
- Any simulated delay experiment must identify the injected delays as simulated.

This candidate supports an archive-based causal forecasting experiment. It does not by itself reconstruct what responders knew at each moment in 2011.

## 4 Use the revised database with targeted extensions

Retain `raw`, `core`, and `analysis` logical sections. Keep large files outside the relational database and preserve immutable references, checksums, processing provenance, and availability status.

### Clarify names and semantics

1. Rename file-level `assets` to `data_assets` or `files`. Reserve `entities` for stations, roads, shelters, structures, and events. This avoids confusion with operational assets in the earlier guide.
2. Separate publisher and upstream producer in the dataset/source catalogue. A processing product and its sensor can share observation origins without being identical sources.
3. Namespace aliases by provider and layer. Spatial closeness does not establish entity identity.
4. Define `available_at` as availability of this specific record version, with a defensible basis. It is not automatically observation or revision time.
5. Keep `ingested_at` server-controlled. Historical imported records should not backdate local system receipt.
6. Keep each raw/versioned record intact; use claim rows when one record makes several property assertions.
7. Distinguish source revisions from changing conditions and local normalisation changes.
8. Use multiple incident associations for cascading hazards; do not force the earthquake and tsunami into unrelated rows.

The unique key `(dataset_id, logical_record_key, version_key)` is useful for idempotency if the version key is based on a source version or stable source-content identity. Do not include a fresh import timestamp in that identity. Record mapping/normalisation versions separately.

### Additional tables or equivalent collections

| Table | Important fields | Reason |
|---|---|---|
| `claims` | claim ID, record ID, entity ID, property, assertion, units, scope, applicable times | Reliability and conflict apply to assertions, not whole documents |
| `entity_relations` | typed endpoints, applicable interval, knowledge interval, evidence, method | Geographic/operational graph with auditable dependencies |
| `feature_definitions` | variable, unit, transformations, causal policy, resampling rule, version | Prevent incompatible columns from entering one feature channel |
| `feature_snapshots` | cutoff, included record/version IDs, mode, mapping version, checksum, file reference | Reproducible model inputs |
| `labels` | target definition, entity/claim, target time, value/bounds, origin, adjudication, label-known time | Separate later ground truth from inputs |
| `model_runs` | model version, training cutoff, fit records, splits, feature version, metrics, status | Reproducible training and calibration |
| `predictions` | run ID, issued time, input cutoff, target/horizon, point/interval/distribution, mode | Preserve forecast origin and applicable future time |
| `assessment_versions` | evidence cutoff, flags, reasons, prediction references, rule version | Forecast output supports an assessment without overwriting evidence |

Retain typed measurement, state, alert, forecast, document, media, and aggregate extensions. Every value must keep its unit, datum/reference system where relevant, aggregation meaning, and quality metadata.

## 5 Retrieval is not the prediction model

Use PostgreSQL/PostGIS to enforce incident, entity, property, time, permission, and geographic constraints. Use embeddings to retrieve related narrative evidence among eligible records.

Recommended order:

1. Check reader/worker permissions and requested mode.
2. Select eligible incident/entity/area and property families.
3. Apply the correct knowledge/availability cutoff.
4. Select applicable record versions and valid geography.
5. Rank eligible text semantically if needed.
6. Construct model features from defined measurements and relations.

Country/region/place-name embeddings do not guarantee geographic proximity. PostGIS geography distance queries support explicit distances in meters. For tsunami or river propagation, ordinary nearby distance is not a validated causal relationship. [PostGIS ST_DWithin](https://postgis.net/docs/manual-3.5/en/ST_DWithin.html)

With three incident entries, exact queries and small similarity searches are sufficient initially. Approximate vector indexes can interact with filtering and return insufficient eligible results; compare recall with exact retrieval before making them critical. [pgvector documentation](https://github.com/pgvector/pgvector)

A retrieved nearby report remains evidence requiring applicability checks. It does not automatically raise reliability or become a forecast label.

## 6 Construct tensors only after feature definitions exist

The proposed `[row, feature, source, time]` array is usable only if row identities, feature semantics, sources, and time alignment are defined. Raw row 100 in a damage table is not the same object as row 100 in an earthquake catalogue.

A practical first view is:

```text
Canonical input: irregular events linked to entities and variables

Derived aligned view:
X[time_bin, entity, feature]

Companion arrays:
M[time_bin, entity, feature]       observed-value mask
A[time_bin, entity, feature]       age of latest eligible observation
Q[time_bin, entity, feature]       quality metadata or encoded flags

Training batches:
X_batch[batch, lookback_step, entity, feature]
```

If multiple sources observe the same entity/property, either add a defined source axis or retain source-specific features and provenance. Do not aggregate opposing reports into a mean that conceals conflict.

Continuous time is represented by event timestamps and elapsed-time features. A conventional dense tensor has discrete indices; choose bins explicitly. For a regular one-minute view, do not label forward-filled values as observations. Store their ages and masks; retain actual sampling intervals.

Keep entity/variable/source index maps, source record IDs, mapping version, bin rule, unit conversions, and snapshot checksum. Zero, missing, carried-forward, predicted, and imputed values must remain distinct.

Start with raw water-column measurements and causal transformations such as past-only differences, rolling slopes, and training/prefix-based centering. Choose lookback/horizon settings by cadence and validation. A 60-minute lookback with 15- and 30-minute horizons is an initial experiment configuration, not a recommended operational setting.

## 7 Separate prediction targets

| Target | Question | Labels needed | Initial suitability |
|---|---|---|---|
| Measurement forecast | What measurement is expected at a specified future time? | Actual later measurements with explicit time matching | Feasible with DART measurements |
| Current claim consistency | Does a claim describe the current state within defined tolerance? | Current independently supported state and claim semantics | Only for properties with suitable reference evidence |
| Future endpoint consistency | Will the claim match state at time t plus h? | Later verified state at the target time | Possible after target/tolerance definition |
| Persistence until first material change | Will the claim remain usable throughout the horizon? | Change observations or interval bounds | Requires adequate temporal coverage |
| Source reliability | Was a source's observation correct when made? | Adjudicated original-observation outcomes | Not supplied by forecast residuals alone |
| Final damage prediction | Which structures will have a damage category? | Outcomes plus genuinely earlier input features | Separate task; undated damage is not temporal reliability data |

For the first demonstration, predict future station measurements and show that the latest reading may cease to represent conditions. A deep-ocean measurement forecast is not automatically a coastal wave-height or evacuation forecast.

For a numeric report value v, define an explicit tolerance epsilon and applicable property. Future endpoint consistency concerns whether the true value at the target time falls inside `[v - epsilon, v + epsilon]`. Persistence concerns all relevant times through a horizon. These targets differ when conditions change and then return.

Forecast intervals alone are not calibrated claim-validity probabilities. A marginal coverage guarantee also does not establish a correct probability for each incident. Initially expose an explained model-based reconfirmation flag, the forecast interval, and its calibration status.

## 8 Model progression and loss design

### Baselines before complex models

1. Persistence forecast using the last eligible measurement.
2. Past-only local trend or a suitable fitted time-series/state-space baseline.
3. A compact supervised model using lag values, elapsed times, masks, and quality features.
4. A small GRU/GRU-D-style comparison for missing and irregular observations.
5. Graph-derived features, then a temporal graph model if labels and time permit.

GRU-D incorporates missingness masks and time intervals; its original results do not validate this disaster use case. Latent ODE methods address arbitrary time gaps but add complexity that must be justified. [GRU-D](https://arxiv.org/abs/1606.01865), [Latent ODEs](https://arxiv.org/abs/1907.03907)

For measurement forecasting, use an appropriate regression or probabilistic loss, such as Huber loss or quantile loss. Mask unavailable outcome measurements. Define how irregular target times are matched; do not interpolate a missing label and silently treat it as actual truth.

Binary cross-entropy is appropriate only for a defined binary target with defensible labels. It is not a generic replacement for missing reliability ground truth.

A relevance-weighted loss must state why weights are valid: decision importance, labelled target coverage, or a documented sampling policy. Learnable attention is an option, but attention weights do not prove physical relevance or source truth. Do not reward use of incoming information simply because it is new; new evidence can be irrelevant, duplicated, or wrong.

Replace undefined low/mid/high information classes with measurable descriptors: age, coverage, short-window change rate, variability, conflict, and predictive uncertainty. Rapid change and low reliability are separate conditions; accurate sensors can observe rapid change.

## 9 Time-safe training and evaluation

Use one model for the initial station/property experiment. Keep hazard-specific variables and heads separate when extending to unrelated disasters. Three incident entries alone do not establish cross-disaster generalisation, even if they contain many correlated rows.

For the checked DART period, an illustrative initial split is training on March 1-8, validation on March 9-10, and testing on March 11-20. The tsunami event then occurs in the test period. A model trained/validated mostly on quiet conditions may fail under that change; report it rather than moving the event into training to improve the demonstration.

Use rolling forecast origins inside each split. Past test observations may become later forecast inputs in a declared sequential evaluation, but model fitting/calibration updates must follow their stated policy. Training labels must fall within the training period; remove windows crossing fit cutoffs. Overlapping-window evaluation requires dependence-aware interpretation.

Fit scalers, imputers, tidal baselines, feature selection, embeddings based on event data, thresholds, and calibration only on their eligible fit data. Do not use symmetric interpolation/smoothing, full-period statistics, final boundaries, or revised catalogue values as though they were available earlier.

Distinguish three modes:

- Local system replay uses actual local ingestion history.
- Historical availability replay uses defensible public availability of each version.
- Retrospective causal forecasting uses archived measurements with past-only features, without claiming authentic historical delivery times.

Report MAE/RMSE or another appropriate error by horizon, persistence-relative skill, interval coverage/width, phase-specific performance, abstention rate, and failure cases. For validity classifiers report probability quality and incorrect-current rate only with suitable labels. Evaluate source outages and synthetic delays separately and label their origin.

## 10 Graph use in the predictive component

Keep three relationship families distinct:

- Provenance: originals, copies, corrections, source versions.
- Domain: stations, assets, physical or operational dependencies, with evidence and applicability.
- Learned statistical relationships: similarities or associations with training and validation provenance.

A predictive model can use graph-derived features or eligible neighbouring observations. Enforce knowledge cutoffs, units, variable compatibility, independent origins, and any defined propagation lags. Geographical distance alone cannot create a confirmed tsunami travel relationship.

A TGN experiment should define event types, prediction horizon, graph features, labels, and holdout policy before implementation. It must improve on simple baselines or provide a measured additional benefit. Do not transfer a published link-prediction benchmark result into a claim of disaster reliability accuracy. [Temporal Graph Networks](https://arxiv.org/abs/2006.10637)

Keep learned relationships separate from reviewed domain relationships. Prediction output may propose a recheck; it must not create official authority, erase a conflict, or label itself as an observation.

## 11 Prediction storage and output contract

```json
{
  "prediction_id": "example-contract-only",
  "entity_id": "dart-station-21418",
  "incident_id": "tohoku-2011",
  "variable": "water_column_height",
  "unit": "m",
  "generated_at": null,
  "forecast_origin_at": "2011-03-11T06:00:00Z",
  "input_cutoff": "2011-03-11T06:00:00Z",
  "target_at": "2011-03-11T06:15:00Z",
  "horizon_seconds": 900,
  "feature_snapshot_id": "required-before-running",
  "model_run_id": null,
  "point_prediction": null,
  "lower_bound": null,
  "upper_bound": null,
  "interval_level": null,
  "calibration_status": "not_evaluated",
  "model_status": "not_run",
  "mode": "retrospective_causal_forecasting",
  "value_origin": "model_prediction"
}
```

This example deliberately contains no fabricated forecast. Record actual model generation time separately from the historical forecast origin: an archive experiment generated in 2026 must not appear to have been issued in 2011. Model runs additionally record training/calibration cutoffs, dataset checksums, preprocessing versions, label definitions, split groups, and metrics. Forecasts and imputations never silently become ground truth.

Imputation may improve a feature pipeline, but missing observations remain missing evidence. Preserve imputation method, uncertainty, and mask. Causal prediction uses past-only imputation; retrospective reconstruction can use later information only in its explicit mode.

## 12 Interface and automation changes

Add a predictive panel to the existing overview and why drawer. Show observed history, a vertical assessment-time boundary, future forecast curve/band, selected horizon, evidence cutoff, and calibration/experiment status. Dotted styling and labels should distinguish forecasts and imputations from measured values.

Show five separate states: observed evidence, current assessment, future forecast, missing data, and post-processed retrospective context. A user should be able to inspect why the forecast changed, which records were used, and whether a change was caused by a new measurement or a model version.

Useful output wording is: “The latest station reading may not represent conditions over the selected horizon; obtain a new observation.” Avoid a percentage of report truth unless the probability has been separately defined and evaluated.

A forecast can trigger targeted reassessment, increase verification priority, or identify an uncertain dependency. It must not automatically issue an evacuation instruction or claim a road/shoreline condition that the model does not predict.

## 13 Security and integrity additions

Apply the existing security test guide to the new module. Add checks that:

1. Public requests cannot set model version, training cutoff, calibration status, trusted labels, or prediction values.
2. Future records, fitted full-period transforms, and later graph links cannot enter an earlier snapshot.
3. Predictions and imputed values are excluded from observed-label pools unless an explicit experimental policy says otherwise.
4. Feature retrieval enforces authorisation before exposing records or outputs.
5. Inference requests have bounded horizon, lookback, entity count, graph depth, queue, and cost.
6. Model artefacts come from a trusted registry; arbitrary uploaded executable model/pickle files are not loaded.
7. Input units, masks, time bounds, and finite values are checked; unsupported variables cause abstention or a clear error.
8. Model failures do not mutate evidence or suppress official instructions.
9. A malformed extra data column does not acquire a guessed interpretation or trusted label.
10. Model explanations and retrieved notes are rendered safely and treated as data.

## 14 Working division for the first predictive module

| Owner | Work | Handoff |
|---|---|---|
| A Data | Download/check original temporal files, cadence, units, processing history, availability | Catalogue, raw records, source limitations |
| B Modelling | Define target, tolerance if used, baselines, features, causal transformations, split policy | Versioned model run and results |
| C Backend and graph | Implement snapshot/prediction tables, time-safe queries, provenance, eligible relationships | Prediction API and evidence lineage |
| D Interface | Add measured/forecast/imputed distinction, horizon selection, cutoff and uncertainty display | Inspectable predictive panel |
| E Evaluation | Leakage tests, persistence comparison, event-phase analysis, security checks | Reproducible evaluation and failure report |

First milestones: import one station; establish correct timestamps and units; produce a causal persistence forecast; evaluate a held-out period; add a second model; expose actual outputs; then test another station/event. Extend to report-validity learning only after labels and target semantics are secured.

The broader shared catalogue can hold all three incident entries now. The first predictive proof should remain one well-defined temporal task, with all advanced extensions retained in the innovation plan.
