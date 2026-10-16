# For You: place-first interface and evolving data demonstration

**Status:** discussion draft, 15 October 2026. This document records analysis and a proposed implementation order. No application changes are part of this document.

## The decision we need to make

The current For You screen exposes many useful features, but it makes a visitor assemble the story themselves. The first screen should answer three questions for **one chosen place**: **What is currently reported here? What changed? How recent and well sourced is that information?** A navigable 2D map should make those answers geographic and concrete. Tasks such as checking a forwarded message, asking a question, or inspecting a route should be available when needed, without occupying the default view.

I recommend one active place, a small watchlist, and a clearly labeled incident-wide fallback. A visitor may follow several places, but the primary view should show one place at a time. A compact watchlist can indicate which other followed places need attention. This avoids mixing updates from a road, shelter, zone, and hazard event in one unexplained list.

## What exists today and why it feels scattered

The current implementation is in [`frontend/src/features/public/foryou/ForYouPage.tsx`](../frontend/src/features/public/foryou/ForYouPage.tsx). Its current local draft places a scope chooser and geolocation side by side, followed by change comparison, route checking, silence, message checking, and Ask. Each panel fetches or manages its own data. The arrangement is a modest improvement over the earlier two-column screenshot, but the underlying information hierarchy is still fragmented.

| Current section | Data or behavior | Problem on the default screen | Proposed destination |
|---|---|---|---|
| Places you follow | Place list from `/public`; pins stored in this browser | Setup dominates the page; current evidence is hidden in a disclosure | Compact place switcher and watchlist; selected place evidence visible |
| Use my location | Browser geolocation matched locally to known polygons and nearby tracked entities | Useful once, but its card consumes permanent space; Plus Code is technical detail | Optional “Use my location” action inside place selection; show match and accuracy before applying |
| What changed | `/changes` compares server knowledge at last-seen time with knowledge now | No baseline requires a manual start; no pins silently means whole-incident comparison; up to 12 cards can bury the answer | Short “Since your last visit” section for active place, with an explicit baseline and “See all” |
| Route to a shelter | `/routes` returns known road evidence, its age, and gaps | A route form appears even when the person has not asked for travel; its default endpoints may have no relation to them | Intent-driven task, prefilled from selected place when supported; never imply a safe route |
| Places nobody is reporting on | `/silence` returns incident-wide quiet places and source feeds | Unrelated feed IDs and a semicolon-joined outage paragraph look urgent but lack personal relevance | Show only coverage gaps affecting the chosen place; put full feed health in analyst Source health |
| Check a message | `/rumor-check` compares pasted text or a screenshot with held reports | Valuable, but a large empty form is not a current update | “Check a message” action opening a focused task |
| Ask | `/ask` and optional voice; the answer displays supporting facts | Another empty form and explanation on the default page | Short question entry or action; answer in a focused view with linked evidence |
| Share an observation | Opens report dialog | Useful contribution path | Persistent action, with selected place prefilled and user confirmation |

### What the page actually reads and analyzes

The common source is the selected incident's PostgreSQL evidence snapshot. [`PublicFeatures.current`](../app/features/public.js) loads a knowledge-cutoff snapshot, converts tracked place/property observations to display items, and caches that result for 10 seconds. `/public` sends those items and the incident's known entities to the browser. This is a *reported-evidence picture*, not a forecast or an independently verified safety assessment.

`/changes` takes a previous timestamp and optional selected place IDs. The server reconstructs the earlier knowledge snapshot and compares it with the current one. Its labels (changed, new, stale, expired, conflict, reconfirmed) come from code; if no place IDs are sent, it compares the **entire incident**. The timestamp is currently remembered once per incident in this browser, while followed place IDs are kept in local storage. Place IDs are sent only when a comparison is requested; the server does not maintain the watchlist.

`/silence` combines known inventory items with source activity and expected reporting gaps; the current panel requests the whole incident. `/routes` evaluates available road and destination evidence and may use a configured routing provider, but it is not a safety-certified route. The in-browser alert rule watches pinned items for a changed value, crossed freshness limit, expiry, or new disagreement; it is active while this page is open. The message checker compares extracted claims and similar wording with held reports. Extraction may use Gemini when enabled; the comparison labels are code-driven. Ask may use a grounded model, with the facts used returned alongside the answer. Translation is optional model output. The first-screen place summary should be understandable when every AI feature is disabled.

Other clarity problems to address:

1. **Scope changes without a strong signal.** When nothing is pinned, the comparison covers the whole incident. The page title changes, but a visitor may still assume the results are personal.
2. **Evidence age and event severity are easy to confuse.** “Out of date” describes an observation, not necessarily a worsening condition. A red feed outage must not look like a red hazard warning.
3. **The same property has several time meanings.** Observation, publication, receipt, and last visit can differ. The primary card should say “Observed at …”; an evidence drawer can show the full chain.
4. **A quiet place is not a safe place.** “No report” and “feed stopped” need different language and a clear coverage denominator. Avoid filling the screen with every quiet entity.
5. **The incident can contain many entity types.** A zone, road, shelter, gauge, and event are different objects. Grouped selection exists, but the chosen object's role and geographic relationship to the visitor are still unclear.
6. **Location is not certainty.** A browser coordinate near a boundary does not establish which zone a person is in when accuracy is coarse or geometry is missing.
7. **A page refresh is not live.** [`usePublicView`](../frontend/src/hooks/usePublicView.ts) generally polls on a server-suggested interval (default two minutes) and refreshes at freshness-limit crossings. There is no general push channel for newly ingested reports.

## Proposed default For You experience

```text
Incident + data mode: Synthetic scenario / Historical archive / Live
Showing: [Cedar Flats zone ▾]  [Use my location]  [Manage followed places]
As of 10:42 local time · Last evidence received 10:39 · [How this is determined]

WHAT MATTERS FOR CEDAR FLATS                [Map | Evidence list]
1. One concise update: reported state, observed time, source, reason it matters.
2. Another update only if it changes the picture or reveals a relevant gap.
3. Optional third item. “See all evidence” opens detail, not another long card stack.

INTERACTIVE 2D MAP + SHORT TIME CHART
A real cartographic basemap: river, actual road network, settlements, labels and scale.
Tracked place/road/gauge/shelter layers update with evidence. Click one to inspect its source.
If geometry is unavailable: an explicit list/timeline fallback, never invented map coverage.

SINCE YOUR LAST VISIT
One-line count and the most meaningful change; expand for earlier-versus-now evidence.

WHAT WOULD YOU LIKE TO DO?
[Check a message] [Inspect route evidence] [Ask] [Share an observation]
```

### Rules for deciding what appears

These are **presentation rules**, not a hidden AI verdict:

1. Scope to the active place and its explicit geographic relationships. A related road or shelter appears only if the backend can explain the relationship (for example, corridor membership, containment, or distance with a stated limit).
2. Group multiple records about the same property into one update. Show an independent conflict distinctly from a copy or a newer report with the same value.
3. Rank: official warning or substantial status change; unresolved relevant conflict; newly stale or missing critical evidence; reconfirmation; background detail. Ranking must be traceable in the UI, not described as “AI priority.”
4. Show at most three primary items, with a “View all” path. Never turn “no new update” into “safe.”
5. Display **reported status** and **evidence status** separately. For example: “Road reported open” alongside “Observed 4 hours ago; outside freshness limit.”
6. Keep synthetic, archive, and live data visibly distinct. A demo scenario must not share a plain “live” badge with official data.
7. A query failure, a source outage, no records, and no configured place are separate empty states with separate actions.

### Visualization choices

| Visual | Helps answer | Input it requires | When to hide it |
|---|---|---|---|
| Navigable 2D map | “Where is my place relative to the river, real roads, reported area, gauge, and shelter?” | Licensed basemap tiles; georeferenced entities, source-linked report geometry, and a documented geographic basis | Geometry is absent, uncertain, or fictional coordinates would be mistaken for a real neighborhood |
| Property timeline | “Did conditions change, or was the same value reported again?” | Observation and availability times, value, source, revision/copy links | Only one usable point exists |
| Earlier-versus-now strip | “What changed since I last checked?” | Server cutoff comparison for active place | No saved earlier time; first visit should show current information instead |
| Coverage cue | “Is this place actually being observed?” | Inventory denominator, expected cadence, last received evidence, source health | No meaningful coverage expectation is configured |

Maps must not color a region as dangerous merely because its information is stale. Use separate visual channels: hazard/status layer, evidence age pattern or badge, and source coverage. Selecting a card should focus its map feature and timeline point; selecting either visual should open the same source passage and time details. Include a text/list alternative and keyboard access.

### A real 2D map, not a diagram

**Recommendation:** Make the map a main part of the chosen-place view, with a simple information rail beside it on desktop and the map directly after the two or three relevant updates on a phone. Use MapLibre GL JS, already declared in [`frontend/package.json`](../frontend/package.json), to render a proper street/topographic basemap and live GeoJSON/vector layers. MapLibre supports camera fitting, interactive features, time filters, and updating a GeoJSON source without rebuilding the map ([GeoJSON source API](https://maplibre.org/maplibre-gl-js/docs/API/classes/GeoJSONSource/), [time-slider example](https://maplibre.org/maplibre-gl-js/docs/examples/timeline-animation/)). Default to a flat, north-up 2D view; a dramatic tilted camera can obscure distances and uncertainty.

The current [`PlaceMap`](../frontend/src/components/map/PlaceMap.tsx) is explicitly a schematic SVG with no basemap. There is also an unreferenced [`MapLibreCanvas`](../frontend/src/components/evidence/map/MapLibreCanvas.tsx) that hardcodes a Tohoku center, a synthetic inundation polygon, and external Esri/OpenTopoMap tiles. It depends on prototype types/theme state and is not wired to current public data. Treat it as a renderer experiment, not a finished map component. Before use, replace the fixed center/layers with a server-provided map contract, confirm tile-provider terms, preserve attribution, and remove HTML construction from untrusted feature text.

**Geographic integrity is the gate.** The current flood simulator draws a fictional Rangapani river, villages, and roads around `26.2, 91.7`. Those coordinates place the fiction in a real part of India; a real basemap underneath would make the invented river and roads look physically real. For the first map-backed demo, choose a bounded **real geographic area** and import its actual river, road alignments, settlement locations/boundaries, and verified gauge coordinates. The evolving flood and reports can still be synthetic, but every synthetic claim about a real feature must be labeled as a simulation. Alternatively, build a fully fictional, cartographically complete basemap from an internally consistent synthetic road/river/settlement network. That would be a real pan-and-zoom 2D map experience, but it would not be real-world geography. Do not simply place the current randomly shaped features over street tiles.

| Map layer | Geographic input | Visual treatment | What a click explains |
|---|---|---|---|
| Basemap | Licensed map tiles for the chosen real area, or an authored fictional basemap | Quiet roads, waterways, settlement labels, scale and attribution | Geographic context only; never a live status |
| Active place | Verified polygon or point in PostGIS, with geometry basis | Strong outline/marker and fit-to-place camera; no opaque fill over the basemap | Place type, scope, source of geometry, matching confidence |
| River gauge | Verified station point and datum | Distinct gauge icon; measured-value sparkline in a small card | Value, unit, threshold source, observation time, feed time |
| Roads and shelters | Actual mapped alignment/site plus linked status record | Road line segment and shelter icon; status by icon/line style, age by secondary pattern | Reported status, source, observed time, freshness, gaps |
| Hazard extent | A versioned polygon from a named official source or an explicitly synthetic model output | Translucent fill and clear boundary; timestamp and “reported/modelled” label | Origin, validity time, method, uncertainty; no implied precision beyond source |
| Coverage gap | Inventory with expected source cadence and geographic scope | Muted hatch/outline, never the hazard red | Which evidence is missing or delayed, and since when |

The map's **time control** should offer “Now” plus a short replay slider with a persistent as-of label. Advancing a synthetic run changes gauges, status lines, source-linked extents, and evidence cards together. A small “before / now” comparison is useful only when there is a real change; avoid a permanent dual-map screen that duplicates labels. Animate transitions between actual time steps, with pause and reduced-motion support. For You defaults to the selected place and nearby *relevant* features; the incident-wide map belongs in Situation overview. Limit visible switches to “Reported conditions,” “Evidence age,” and “Sources/coverage”; a layer legend states precisely what each color, line, and hatch means. Start with a clear vector street/topographic style. Add licensed satellite imagery only if it answers a specific question such as locating a river crossing; imagery does not show current flood depth or road passability by itself.

**Tile delivery:** Use one licensed source with reliable attribution, not a grab bag of public tile endpoints. For a repeatable local demonstration, a bounded vector-tile extract in PMTiles can be served with the app and rendered by MapLibre ([PMTiles MapLibre guide](https://docs.protomaps.com/pmtiles/maplibre)); record extract date, geographic bounds, source license, and size. OpenStreetMap map data requires contributor attribution ([OSM license](https://www.openstreetmap.org/copyright)); the community's public raster tile server does **not** allow bulk/offline prefetching, so it is not the source for a packaged demo ([tile usage policy](https://operations.osmfoundation.org/policies/tiles/)). A hosted tile provider is simpler for a public deployment but adds a key/quota/service dependency. Google Map Tiles is possible with billing and a key, but its attribution and caching rules make it a separate product decision ([Google tile policies](https://developers.google.com/maps/documentation/tile/policies)). The first coding slice should measure map load, tile size, and graceful tile failure on a normal laptop and phone.

**Data boundary:** Basemap tiles are contextual cartography. Incident geometry and evolving status come from PostGIS and the same evidence snapshots as the text. A map feature needs stable ID, geometry, geometry source/basis, incident/mode, as-of validity, reported status, evidence age, source record IDs, and uncertainty. The API should return only features relevant to the selected viewport/place and time; use GeoJSON for the bounded first scenario, then vector tile overlays only if measured size or performance requires them. No Gemini-generated coordinates or flood polygons should go directly into the map.

### Personalization and privacy

Keep the current on-device pins. Add one active place; do not send precise device coordinates merely to render the page. Geolocation remains opt-in and is matched locally when possible. If the visitor chooses to submit a location, show the exact place/Plus Code being attached before sending. If they follow no place, offer a compact place setup and an explicitly named “Incident overview” link rather than silently treating the whole incident as “For You.”

## Evolving synthetic channel: make the visuals change for a reason

The existing [`sim/`](../sim/) generator already has deterministic wildfire, tsunami, and flood worlds, six reporting source types, late/copy/conflicting reports, outages, append-only records, and hidden `sim.truth`; see [`docs/simulation.md`](simulation.md). It generates and loads a complete run in one transaction. That supports historical replay, but it does not create an unfolding stream for a public visitor.

The proposed channel extends that system. It is **synthetic and explicitly labeled**. The state engine controls what physically happens; source agents publish observations about that state at different times. Gemini may direct a bounded scenario or write source text, but it must not be the authority for a road's true state or for timestamps. This makes the stream repeatable, explainable, and scoreable.

```text
Scenario seed + hazard model + virtual clock
       ↓ deterministic ground truth (hidden from public API)
Source schedulers: official / gauge / facility / citizen / news
       ↓ observations, delays, revisions, copies, gaps, disagreements
Optional Gemini director + text writer
       ↓ schema-validated proposed source text only
Append-only ingestion into synthetic incident in PostgreSQL/PostGIS
       ↓ existing review, comparison, freshness, search, public read models
Revision event → UI refetches selected-place summary/map/timeline
       ↓ visible change with source, observed time, received time, reason
Presenter controls: pause / step / speed / reset in isolated demo run
```

**Gemini's useful role:** Generate plausible, varied bulletin and witness wording from a supplied structured state and source persona; propose a bounded next story beat (for example, “the second flood pulse starts”) for the deterministic engine to validate; produce paraphrases/translations for evidence-search evaluation. It should not silently alter hidden truth, create an official attribution, assert a source is independent, or invent a geometry. Constrain outputs with a JSON schema and validation, log prompt/model/output/version/cost, and allow a preauthored fallback so the demo works without Vertex access.

**Data contract for each emitted item:** `run_id`, `incident_id`, `data_mode=synthetic`, `source_id`, `source_kind`, stable `record_key`, `entity_key`, `variable_key`, value and unit, `observed_start/end` (nullable when unknown), `published_at`, `received_at`/scenario availability, raw text/object hash, optional quoted passage, revision/copy links, review state, geometry reference, and model generation metadata when applicable. Preserve the original text and raw object; extracted claims remain reviewable. Store hidden truth separately, as today. The browser should consume server read models, not a parallel mocked feed.

**Clock and delivery:** Give each run its own virtual time; do not change the global database/server clock. The query path needs an explicit, authorized scenario cutoff so all panels agree on “now.” Emit an event containing run ID and monotonically increasing revision. Server-Sent Events are adequate for a one-way update signal; after each event the client refetches authoritative data. Reconnect with last revision; use a slow polling fallback. Never call Vertex for each animation frame or keystroke. Store scenario events so replay and reset are deterministic.

**Minimum scenario script:** Baseline official alert → copied alert with no independent confirmation → paraphrased/translated witness post → independent conflicting observation → source outage → later genuine state change → official revision/reconfirmation. Give each beat a place, source text, observed/published/received time, expected comparison relationship, and expected map/timeline effect. Keep the expected labels in evaluation data outside algorithm inputs. One small, well-authored scenario is better than thousands of filler reports.

**Map data gap:** The current simulator publishes a wildfire extent, but its flood and tsunami extents are not published. For a map-backed flood demo, first anchor the world to verified geography or build the complete fictional basemap described above. Start with accurate gauge points, roads and chosen-place boundaries; show flood reports on those features without inventing an inundation polygon. A true changing inundation layer requires model-generated scenario geometry with an explicit “synthetic extent” label and geometry/time lineage. Do not shade regions from prose alone.

The proposed concrete pilot is the **Cedar River at Cedar Rapids**, with real gauge/city geometry, synthetic observations, and a stage-selected NWS *modeled* footprint. Its source checks, unit conversion, timed report script, database mapping, and remaining GIS import gates are specified in [`docs/cedar-rapids-flood-simulation-spec.md`](cedar-rapids-flood-simulation-spec.md).

**Real-source path:** Keep it separate from the synthetic channel. Earlier exploratory calls found NOAA NWPS/USGS gauge responses, an NWS alert endpoint, and India SACHET RSS/CAP material; one CAP geometry endpoint and server-side collector connectivity still need revalidation. Before integration, save raw response samples, license/terms, update cadence, stable identifiers, observation and publication time behavior, geometry, failure behavior, and source-specific freshness limits. Test the collector from the actual deployment environment. No real-source claim should be shown as locally personalized until its geographic scope is verified. Useful starting documentation: [USGS Water Services](https://waterservices.usgs.gov/), [NWS API](https://www.weather.gov/documentation/services-web-api), [NOAA National Water Prediction Service API](https://api.water.noaa.gov/), [SACHET](https://sachet.ndma.gov.in/).

**GCP scope:** The local scripted version needs no new GCP permission. Gemini/Vertex generation needs the application service account to invoke the chosen Vertex models in the selected project and region (the `roles/aiplatform.user` binding discussed earlier may cover this; verify the exact API/model authorization with a smoke test). A Google map or Routes API, cloud hosting, Pub/Sub, and managed streaming would each be separate decisions with their own enablement, keys, quotas, and cost. Do not grant broad permissions merely to implement the first slice. PostgreSQL remains the authoritative record; Vertex is an optional generation/embedding service.

### Demo and measurement

The presenter should be able to choose a seed, hazard, source degradation preset, and speed, then step through the fixed beats. Every visible change should open to its source record and timing; the hidden truth should be visible only in an evaluation/presenter view. The demo should show a copy that *does not* count as corroboration, an independent disagreement, a missed report during an outage, and a later genuine change. Measure (a) state-to-ingest lag, (b) ingest-to-visible-update lag, (c) duplicate/copy and conflict classification on labeled examples, (d) correct selected-place relevance, (e) query latency under indexed reads, and (f) model calls, tokens, and cost per run. Compare the same scenario with Gemini text disabled to demonstrate which value the model adds.

## Branch audit: what can be reused

Read-only inspection of the local remote-tracking refs on 15 October 2026; no branch was switched or merged.

| Branch | Finding | Reuse decision |
|---|---|---|
| `origin/priyali` | Early repository branch; no comparable For You or visualization implementation | Nothing relevant to import |
| `origin/priyali-clean` | Separate frontend prototype with a Hurricane Florence replay, timeline, decay chart, spatial staleness map, and detail drawer | Reuse interaction ideas or carefully extract small presentational pieces **after** replacing mock data and adapting to current types/API |
| `origin/nayna` | Contains an older For You arrangement plus an illustrative map using hardcoded mock features and incident metrics | No direct import for the personalized page; design reference only |
| `origin/Shaunak` | No comparable For You/map components in the inspected tree | No direct import candidate |

`origin/priyali-clean` is **not a safe wholesale merge** into the current application: its tree replaces the current Node API, PostgreSQL integration, public features, and current frontend contracts with a separate service/mock setup. Specific observations:

- Its `FlorenceDemonstrationPage`, `MultiSourceTimeline`, `InformationDecayChart`, `SpatialStalenessPanel`, and `FlorenceDetailDrawer` provide useful interaction patterns: linked selection, chronological evidence, map/list alternative, and source detail.
- `florenceService.ts` reads `MOCK_FLORENCE_RECORDS` and mock staleness cells with simulated latency. The branch tree contains no Florence archive data files, despite UI text claiming downloaded/verified records. Treat those claims as unverified until actual source bytes, hashes, and import provenance exist.
- The decay chart lets a user choose an arbitrary half-life and applies it to records. This is a **provisional model**, not a validated risk or trust score. For public For You, show observed age and source-specific freshness thresholds from the backend; keep experimental decay curves in an analyst evaluation area if retained.
- The Florence MapLibre canvas demonstrates GeoJSON source updates and selected-feature behavior. Its North Carolina center, basemap choices, staleness thresholds, and Florence types are hardcoded. Extract only the generic update/selection pattern. The current package already declares MapLibre; test component compatibility and tile delivery when coding begins.
- The branch's public `SituationOverviewPage` uses illustrative fixed metrics, not the present database; its map-first composition can inform layout, but its displayed numbers must not be carried over.

The current For You implementation already has live backend reads, local place pins, change comparison, source-aware result text, and a report path. Retaining those contracts and reorganizing the presentation is lower risk than transplanting a second application shell.

## Proposed implementation order, after design agreement

1. **Lock the single-place story.** Define the selected-place URL/local state, what counts as a related entity, and the first-screen content contract. Sketch desktop and narrow-screen layouts with actual current response examples, including empty and outage states.
2. **Build a server-owned selected-place summary.** Reuse current public/change/silence evidence logic; return current properties, top relevant updates, coverage, source links, time fields, and an explainable ranking reason. Avoid each card independently redefining scope.
3. **Choose and verify the map geography and tiles.** Assemble one bounded real-area basemap with documented feature geometry, or one complete fictional basemap. Prove road/river/gauge alignment at multiple zoom levels; record license/attribution. Do not reuse the current random site shapes on real tiles.
4. **Recompose For You with a map.** Place switcher → three-item summary and interactive 2D map → linked short timeline/change comparison → action menu. Move incident-wide feed health and unused forms out of the default scroll. Verify desktop/mobile, map/list parity, source details, and the selected-place camera.
5. **Deliver a scripted streaming scenario.** Extend `sim/` to commit one beat at a time, add per-run virtual clock and revision events, and let the client refetch on SSE with polling fallback. Prove map, chart and evidence cards agree at each step.
6. **Add optional Gemini text/director.** Validate against the fixed scenario truth and schema; show provenance/cost; keep deterministic fallback. Do not let generated text become accepted evidence without the normal review rules.
7. **Add versioned hazard extents only if defensible.** Start with known shapes and points; introduce synthetic extents only with lineage and a tested time series. Do not add a heat map or flood fill just for visual drama.
8. **Pilot one real feed separately.** Ingest a bounded, attributable stream after endpoint, license, region, collector egress, and quality checks pass. Never combine it visually with a synthetic run without prominent separation.

### Acceptance checks for the interface and streaming demonstration

- A first-time visitor can choose a place and immediately say which place, incident, data mode, and time they are seeing.
- A followed-place visitor sees the most important *relevant* update without scrolling through setup cards or unrelated feed IDs.
- Each visible status answers “who reported this, what was observed, when, and why does it appear here?” within one expansion or click.
- Two reports that say the same thing but derive from one source do not render as two independent confirmations.
- “No report,” “source stopped,” “report stale,” “conflicting reports,” and “reported condition changed” look and read differently.
- A visitor can pan/zoom a real 2D basemap, return to the chosen place, identify road/river/gauge context, and read attribution; the same selection stays synchronized across list, map, and time chart. If geographic data or tiles are absent, the fallback says so.
- Synthetic events visibly update the selected place without a manual browser refresh, and the evaluation log can reproduce the displayed sequence.

## Questions to settle before implementation

1. Should the default active place be the first followed place, or should we require the visitor to choose it explicitly on first visit? I recommend explicit first choice, then remember it on this device.
2. Should “Since your last visit” refer to the last time the visitor opened this **place**, rather than any For You visit? I recommend a per-place baseline so comparisons remain intelligible when switching places.
3. Should the Cedar Rapids corridor in the linked scenario specification be the first map-backed flood pilot? Its gauge, thresholds, GIS layers and FIM service have identifiable sources, but the actual geometry bytes and city reuse terms still need to pass the documented preflight. The first fixture intentionally omits a shelter until a real facility geometry can be verified.
4. Is the first map intended for the public For You page, the analyst demonstration, or both? I recommend the same underlying map data with simpler public controls and richer analyst inspection.

