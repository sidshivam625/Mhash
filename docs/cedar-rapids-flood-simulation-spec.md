# Cedar Rapids flood: map-backed synthetic scenario specification

**Status:** implementation specification for review, 15 October 2026. No application or database code has been changed. All flood conditions, operational reports, road statuses, and scenario times below are **invented training data**. Real geography and published reference thresholds are used only as anchors.

## Why this pilot

Use a bounded Cedar River corridor in Cedar Rapids, Iowa, centered on the real Cedar River gauge at **41.971944, -91.666944** (NWS CIDI4, USGS 05464500). The [NWS gauge page](https://water.noaa.gov/gauges/cidi4) identifies the station and lists action/minor/moderate/major stages of approximately **10/12/14/16 ft**. The [NWS flood inundation map service](https://mapservices.weather.noaa.gov/static/rest/services/NWS_FIM/FIM_cidi4/MapServer) provides modeled layers for this location. The [city road-centerline service](https://crgis.cedar-rapids.org/arcgis/rest/services/Maps/FutureLandUse/MapServer/2) and [neighborhood polygon service](https://crgis.cedar-rapids.org/arcgis/rest/services/Maps/NeighborhoodAssociations/MapServer/0) advertise GeoJSON queries. These are concrete sources for a street map with a true gauge point, river setting, road alignments, and selectable areas.

This choice is **not yet a complete import**. The source catalogs were checked, but actual Cedar Rapids GIS GeoJSON downloads failed from this machine due to TLS and must be retried from the intended collector environment. The city data's reuse terms, selected road IDs, selected neighborhood polygons, and precise stage-to-inundation-layer mapping must be verified before loading. A listed map service is evidence of availability, not proof that our collector can retrieve and lawfully package its data.

## What is real and what is simulated

| Item | Origin | Treatment in app |
|---|---|---|
| Basemap, river, city streets | Licensed map/city GIS geometry, captured as a dated extract | Real static geography, with provider attribution |
| Gauge location and identity | NWS/USGS CIDI4 / 05464500 | Real station **location** only; never label simulated readings as USGS observations |
| Neighborhood/road geometries | City GIS, after ID and geometry validation | Real static assets copied into an isolated synthetic incident with source IDs |
| Flood category thresholds | NWS CIDI4 published metadata, captured and versioned | Reference lines on a chart; crossing a threshold is not itself an issued warning |
| Inundation layer | NWS FIM stage library, after validation | **Modeled planning footprint conditional on a stage**, not an observed flood boundary or a route-safety layer |
| Gauge readings, alert text, road reports, outages, review decisions | This deterministic scenario | Synthetic evidence, unmistakable `TRAINING SIMULATION` label on every public view and source detail |
| Hidden actual state in the fictional scenario | Deterministic state engine | Owner-only `sim.truth`; never sent to public map or used to make source reports magically accurate |

No real organization is impersonated as the publisher of the invented records. Scenario sources should be named **Simulation gauge feed**, **Simulation road operations**, **Simulation community observation**, and **Simulation news copy**. The real NWS material is cited only for the fixed reference thresholds and hypothetical inundation shapes.

**Unit contract:** NWS CIDI4 stage and the authored knots below are in feet. `ref.variables.gauge_height` has canonical unit **metres** in this database. The scenario writer must convert feet to metres for `analysis.claims.value_num`/`unit_key='m'`, while preserving the original feet value and wording in the immutable source payload. For example, **12.4 ft = 3.77952 m**. The current [`displayValue`](../app/features/items.js) prints numeric values with the variable's canonical unit symbol and does not convert a claim supplied in feet; inserting `12.4` with `unit_key='ft'` would incorrectly display **12.4 m**. The first coding slice must either add an explicit per-entity display-unit conversion to feet across cards, comparisons and charts, or show converted metres consistently while presenting the NWS feet thresholds in converted metres. Never silently mix units in the map or comparison logic.

## Geographic import contract

Initial area of interest for validation: **longitude -91.71 to -91.62; latitude 41.94 to 42.01**. This is a pilot bounding box, not a claim that all chosen assets or flood extents fit inside it. After reading real geometries, trim it to the smallest useful viewport containing the gauge, two candidate neighborhoods, one road crossing/approach, and the relevant inundation layer.

| Required asset | Stable external ID / query | Preflight before use |
|---|---|---|
| Gauge | NWS `CIDI4`, USGS `05464500`; coordinates from NWS FIM service | Confirm point within chosen viewport, vertical datum and stage units |
| Two followed areas | City `NeighborhoodID` from neighborhood polygons; Taylor and Ellis Harbor are **candidates**, not confirmed selections | Fetch geometries; confirm they are within/near the study area and that the names/IDs match the downloaded features |
| Tracked road segment | City `CENTERLINEID` from road-centerline GeoJSON; choose one near a modeled footprint | Confirm real alignment and ID; clipping a road by a flood polygon does **not** assert closure |
| River/waterway | Dated city/OSM geometry or basemap extract | Inspect alignment with gauge and road at several zoom levels; retain source attribution |
| Hypothetical inundation footprints | NWS FIM CIDI4 stage library or service layer | Fetch a bounded sample; establish its vertical datum, stage correspondence, CRS, geometry validity, download/use terms and disclaimer |

Ask the GIS endpoints for `outSR=4326` and GeoJSON when supported; retain raw responses and SHA-256 checksums. Store geometry source URL, provider feature ID, retrieval time, license/terms, original CRS, transformed CRS, and any clipping/simplification in a manifest. Reject invalid, empty, off-area, or mismatched features. Preserve full geometry for spatial logic; simplify a separate display copy for the browser. The `core.entities.geom` copy belongs to a **synthetic** incident even when its shape came from a real city source. Its `geometry_basis` and attributes must disclose that distinction.

Do **not** add a shelter in the first fixture just to complete a dashboard. A real, verifiable facility location and a clearly simulated operating status can be added later. Do not invent a shelter point on a real school or community center.

## Deterministic state and source stream

Use relative scenario time `T+hh:mm` with a run-specific virtual epoch. `seed`, versioned scenario definition, selected geometry manifest, and virtual epoch reproduce the same run. The hydrograph is a set of authored knots with interpolation; optional seeded measurement noise is bounded (for example ±0.08 ft). These values are **plausible demonstration inputs, not a forecast or a reconstruction of any flood**.

| Scenario time | Hidden gauge stage, ft | Hidden road condition | What a simulated source may reveal |
|---|---:|---|---|
| T+00 | 10.5 | open | Baseline gauge reading and road report |
| T+06 | 11.7 | open | Gauge rising; stage below the published minor threshold |
| T+12 | 12.4 | open | Gauge reading; NWS reference band is “minor” at 12 ft |
| T+18 | 14.5 | restricted | Gauge reading; independent road observations begin to disagree |
| T+24 | 15.7 | closed | Gauge feed is silent; the public should **not** see this hidden value |
| T+30 | 16.4 | closed | Major-stage truth exists only in `sim.truth` while gauge feed is silent |
| T+34 | 16.2 | closed | Gauge feed resumes and the public picture catches up |
| T+42 | 14.2 | closed | Gauge falls; road remains closed until separately reported otherwise |
| T+50 | 15.6 | restricted | Second pulse; a new road report may lag the actual change |
| T+60 | 13.2 | open | Explicit new road-operations report, not an inference from stage |
| T+72 | 10.6 | open | Final reconfirmation; the scenario run can stop |

Interpolate gauge truth between knots at a fixed interval (for example 5 minutes); use explicit state segments for road truth. The source schedulers observe that truth imperfectly. The **public read model sees only emitted and, where required, reviewed evidence**. Never let the chart or inundation layer animate from hidden truth during an outage.

### Curated source events that make the demo explainable

The table is a required core script; additional routine gauge points can be generated from cadence rules. `Observed`, `published`, and `received` offsets are separate in every record. Times below show approximate ordering; exact minute offsets belong in the versioned fixture. `T+` is not a claim of real current time.

| Received by system | Source event and observation | Expected public change |
|---|---|
| T+00:10 | Simulation gauge feed reports 10.5 ft observed T+00 | Baseline gauge point and one current stage card |
| T+12:10 | Gauge reports 12.4 ft observed T+12 | Stage card and chart cross the NWS **reference** minor line; select the matching *modeled* FIM frame if its stage mapping has been verified |
| T+13:00 | Simulation news copy repeats the 12.4-ft sentence, declaring the gauge report as origin | Search finds the copy; no second independent confirmation, no new map condition |
| T+18:10 | Gauge reports 14.5 ft observed T+18 | Stage chart and conditional modeled footprint update together |
| T+19:25 | Community observer says tracked road is blocked at T+19; report awaits review | Show as an unreviewed observation in evidence detail, not as settled road status |
| T+20:30 | Scenario reviewer accepts that claim after its scripted review event; road operations reports the road open as of T+20 | Two independent claims conflict; map road gets a disputed state rather than choosing the newer claim silently |
| T+22–T+34 | Gauge source outage; no gauge reports arrive, while hidden stage rises | Public gauge age grows and passes its freshness limit; public modeled footprint freezes at its last supported frame with an age label |
| T+34:10 | Gauge feed resumes with 16.2 ft observed T+34 | New stage and conditional modeled frame become available; “what changed” explains the gap and update |
| T+35:00 | Road operations publishes a closure, explicitly superseding its earlier open report | Road status changes through evidence; source chain is visible; a prior community copy remains a separate claim |
| T+42:10 | Gauge reports 14.2 ft | Modeled stage footprint may shrink; road stays *reported closed* until a road source changes it |
| T+50:10 | Gauge reports a 15.6-ft second pulse | Chart shows a second rise; timeline does not imply it is a new independent warning |
| T+61:00 | Road operations reports reopening as of T+60 | Road line changes only now; “since your last visit” shows the state transition |

The source story should also include a paraphrased and translated copy for the evidence-search evaluation, but it should not add another primary map marker. Keep expected labels (copy, independent conflict, state change, no report, stale) in a test/evaluation file separate from the records the application reads.

### Example record envelope

This is a **schema example**, not a fetched observation. Every record gets a stable key and an immutable raw text/object hash.

```json
{
  "run_key": "sim-flood-cidi4-s42",
  "incident_key": "sim-flood-cidi4-s42",
  "data_mode": "synthetic",
  "dataset_key": "sim-flood-cidi4-s42-gauge",
  "logical_record_key": "gauge-0013",
  "entity_key": "sim-flood-cidi4-s42-station-cidi4",
  "variable_key": "gauge_height",
  "source_value_num": 12.4,
  "source_unit_key": "ft",
  "canonical_value_num": 3.77952,
  "canonical_unit_key": "m",
  "observed_offset_minutes": 720,
  "published_offset_minutes": 724,
  "received_offset_minutes": 730,
  "source_text": "Simulation gauge feed: Cedar River stage 12.4 ft at scenario T+12:00.",
  "copy_of": null,
  "supersedes": null,
  "geometry_ref": "NWS:CIDI4"
}
```

Convert offsets to timestamp fields at run creation. Do not use an actual NOAA/USGS publisher identity for this dataset. In the present schema, the numerical claim is inserted into `analysis.claims`, the source envelope into `core.records`, the source into `core.datasets`, the place into `core.entities`, and the tracked denominator into `analysis.inventory_members`; the current loader in [`sim/load.js`](../sim/load.js) demonstrates those relationships. The scenario needs a streaming writer that commits batches as they arrive, because the current loader inserts the whole history in one transaction.

The versioned [scenario design fixture](cedar-rapids-flood-scenario.v1.json) records the knots, outage, source schedules, curated reports, copy/revision links, and review event in machine-readable form. It is intentionally marked `design_fixture_not_loaded`, and its geographic slots remain unresolved until the real asset manifest passes preflight. It must not be shipped to the browser because it contains hidden truth.

## How the map changes without pretending to measure the flood edge

1. The basemap and imported city geometries are static. Selecting a neighborhood fits its real bounds; clicking a road highlights its exact imported segment.
2. Each accepted simulated gauge report updates a time-stamped point and sparkline. Reference bands come from captured NWS metadata, not from the model's invented warning text.
3. If the NWS FIM library is validated, select the highest supported library stage **at or below** the latest usable simulated gauge stage. Show “NWS modeled footprint for library stage X ft, selected by simulated gauge value Y ft.” Never interpolate or extrapolate polygon geometry unless a separately documented method is developed. This is a planning visualization, not a measured real-time boundary; the [NWS service itself describes the areas as approximate](https://mapservices.weather.noaa.gov/static/rest/services/NWS_FIM/FIM_cidi4/MapServer).
4. If the gauge is stale or silent, freeze the last model frame and display its evidence age. The hidden hydrograph must not advance the public extent.
5. Road lines change from road-source reports and review/supersession only. Intersection with a modeled footprint can be shown as “possible overlap for inspection,” never turned into “closed” or “safe.”
6. Timeline scrubbing queries what was **available and reviewed** by that virtual cutoff. It must not reveal future reports, future reviews, or future model-frame selection.

This yields an honest, visually strong sequence: river and streets are recognizable, the conditional flood layer expands as *reported* stage rises, it stops updating during a feed outage, and the road remains disputed or closed according to its own evidence. A selected-place card explains each change with the exact record and time.

## Storage and playback changes needed when coding begins

- Reuse the existing PostgreSQL/PostGIS evidence path and `data_mode=synthetic`; do not build a frontend-only animation feed. Copy real static geometries into run-scoped synthetic entities with external IDs and geometry provenance.
- Keep static FIM stage geometry in a versioned, API-readable model-library table or immutable asset manifest **outside owner-only `sim.truth`**. Include stage, source, vertical datum, geometry hash, model version, and disclaimer. The public map API chooses a frame only from a usable gauge claim.
- Keep `sim.truth` owner-only. Create per-run playback state (`paused/running`, virtual cutoff, speed, revision), without changing global `ops.server_now` or `ops.clock` during a public run. The existing `sim.runs` and `sim.truth` append-only contract stays intact.
- Write each due source batch through a transactional simulator ingestion path, then publish a monotonic revision event. The client refetches selected-place items/map/timeline; invalidate the current 10-second public cache for that incident. A slow polling fallback handles disconnected SSE.
- Preserve `observed`, `published`, `scenario_received_at`, and review-available times separately. Present the same virtual cutoff to `/public`, `/changes`, map, and evidence detail so no panel sees a different moment.
- Bound the map API by run, place/viewport, time, and geometry size. The first run needs one gauge, two verified areas, one or two roads, a small stage library, and roughly 50–80 routine gauge readings plus the curated source events. This is enough for a changing map and measured search/comparison results without filler.

## Preflight gates before claiming the pilot works

1. Fetch real GeoJSON for one city road and two candidate neighborhoods from the actual collector host; verify HTTP, feature IDs, CRS, validity, bounds, and the city service's reuse terms. The current shell failed TLS, so this remains **open**.
2. Fetch one bounded NWS FIM layer/shape and verify stage-to-elevation mapping, units, vertical datum, geometry, size, and terms. The service lists layers, but the shape bytes have **not yet been validated**.
3. Load the static geometry in a disposable database and view it on the chosen basemap at several zoom levels. The gauge, river, road, selected area, and modeled footprint must align; reject or replace mismatched assets.
4. Run the fixed scenario twice with the same seed and confirm identical report order, values, links, map frames, and evaluation labels.
5. Check the decisive playback moments: T+13 copy adds no independent support; T+20 road disagreement is visible; T+30 stale gauge does not leak hidden major-stage truth; T+34 reported gauge and modeled frame update together; T+42 falling water does not reopen the road; T+61 explicit report does.
6. Test map and evidence at phone width, keyboard navigation, reduced motion, offline tiles, and reconnect. Synthetic labeling must remain visible in screenshot exports and source drawers.

**GCP:** No additional GCP role is needed for this deterministic scenario or MapLibre map. Vertex/Gemini may later write bounded *synthetic source prose* after the core run works, using the existing model-access path. It must not generate coordinates, official-looking real observations, inundation geometry, or operational truth.

