# Synthetic world generator

`sim/` builds realistic, **clearly synthetic** disaster incidents in the database: places with real-scale geometry, a
hidden ground truth of what is happening, and a set of sources that report it late, partially, wrongly and by
copying each other. Real CSVs are kept for model training; this exists so the platform, the analyses and the
experience can be shown end to end, and scored against a truth we know.

Nothing here is a real event, place or organization. Every record is `data_mode = synthetic`, which the database
already keeps out of live assessments and out of any model run on real archive data.

## What it generates

| Hazard | Region (fictional site) | Physics | Official report style |
|---|---|---|---|
| `wildfire` | United States, Sierra-foothill-like county | growing, drifting ellipse; roads close when reached; evacuation zones escalate then lift; shelters fill | ICS-209-style incident status summary: numeric fields plus free-text remarks |
| `tsunami` | Japan, Pacific coast | offshore quake; waves arrive by distance and speed; warning tiers escalate, downgrade, cancel; tide gauges oscillate and decay; low roads flood | bulletin-style information with observation fields and text |
| `flood` | India, monsoon river district | hydrograph with downstream lag and a second pulse; warning levels with hysteresis; villages and roads flood and reopen late | flood situation bulletin with gauge fields and text |

Each run has places (zones, roads, shelters, gauges or the fire itself), an **inventory** (the defined denominator, so
missing coverage is visible), and six sources:

| Source | Structured? | Official? | Habit |
|---|---|---|---|
| `official` | yes | yes | scheduled headline readings, event-driven status changes, periodic re-affirmations, a stale-repeat error rate |
| `facility` | yes | operator | shelter capacity and status at irregular intervals |
| `sitrep_fields` | yes | yes | periodic report numbers, each *as of* hours before publication; later reports supersede earlier ones |
| `sitrep_narrative` | no | yes | the same report's free text; claims are *extracted*, quoted passage kept, **needs review** |
| `citizen` | yes | no | form submissions bursting after real changes, with errors; **needs review** |
| `news` | no | no | copies of official facts (declared origin, no independence), vague-time eyewitness posts, hedged rumours; **needs review** |

Copies are linked to their original (`derived_from`) and carry only a *declared* origin, never a verified one. Reviews and
links are stamped with the scenario clock, so a replay at an earlier time sees only what was known then.

## Scenario presets

Hazard defaults (duration, number of places) are combined with a density preset. Different amounts of structured and
unstructured data are parameters, not hand-edited rows.

| Preset | Structured density | Unstructured density | Notes |
|---|---|---|---|
| `rich` | 0.9 | 0.5 | most places covered by an official feed |
| `sparse_structured` | 0.3 | 0.8 | the picture leans on free text and public reports |
| `sparse_unstructured` | 0.85 | 0.1 | few posts, few narrative remarks |
| `degraded` | 0.35 | 0.2 | official feed down 35-70% of the timeline, shelters 50-80%, high error rates |

`structured_density` is the chance each place is covered by an official feed; `unstructured_density` scales free-text posts
(about 120 x density) and narrative mentions per report (about 10 x density). Override any parameter with `--set key=value`.

## Run it

```bash
npm run sim -- --hazard tsunami --preset degraded --seed 7 --dry-run   # summary only, nothing written
npm run sim -- --hazard flood --preset rich --seed 7                   # writes to the dev database
SIM_DB=my_scratch_db npm run sim -- --hazard wildfire --preset rich    # another database
```

Needs the migrations (`0092`) and the dev profile. Same hazard + preset + seed + end time reproduces the same world
exactly. Without `--end-at` the timeline ends at the current minute, so the incident looks current; the analyst replay
control can step back through it. Evidence is append-only: a run key (`sim-<hazard>-<preset>-s<seed>`) can be loaded once;
use another `--seed` or `--tag` for another copy.

## Score the displayed picture

```bash
docker compose exec -T db psql -U ft_owner -d fftrust -X -v run=sim-wildfire-rich-s42 -f - < sim/picture_accuracy.sql
```

For each tracked status, every hour, it asks the system what it would show and compares with the hidden truth in
`sim.truth`. It reports the share unknown, wrong, right, and **wrong but looking recent**. This measures the simulator's
assumptions, not real-world accuracy. Ground truth is owner-only and no application role can read it.

Measured on seed 42 for the wildfire (accessibility of roads, hourly checks over 48 h):

| Preset | Unknown | Wrong | Right |
|---|---|---|---|
| rich | 11.3% | 11.5% | 77.1% |
| sparse_unstructured | 26.1% | 5.0% | 69.0% |
| degraded | 28.7% | 17.4% | 53.9% |
| sparse_structured | 59.4% | 10.6% | 30.0% |

## What has been checked

* `npm test`: 20 tests pass (9 existing app tests, 11 simulator tests: determinism, time order, value validity, copies
  never verified, density effects, outages, truth continuity, hazard physics, regions, no real-organization names).
* A disposable database built from all migrations accepted one run per hazard and four wildfire presets; the same 12
  hazard x preset runs then loaded into the dev database. The existing app read them (15 incidents listed, overview
  cards produced). `docker compose run --rm test` still passes 243 SQL assertions.

## Known limits

* **Freshness thresholds are shared across hazards.** `analysis.freshness_rules` is keyed by variable and entity type
  only, so one threshold serves a tsunami (minutes) and a flood (hours). At the current time the *rich* tsunami run shows 30 of
  37 properties as stale, which is a threshold/cadence mismatch, not a data fault. Fixing it needs a hazard dimension on the rules
  and a small change in the app's rule lookup; not done.
* The unstructured sources do not run text through an extractor: the claim is generated with its quoted passage and
  marked `simulated_extraction`. A real extraction step has not been built.
* Wave heights, stages and areas are simplified physical models, good for plausible dynamics, not for forecasting.
* Only the extent of the wildfire is published as geometry; tsunami and flood extents are not.
* Place names are invented and may coincide with real ones. Coordinates are an arbitrary fictional site.
* Region-specific wording is limited to names, agencies, units and warning tiers; text is English only.
* The 12 runs now in the dev database are permanent until the dev volume is reset (`docker compose down -v`, which needs approval).
