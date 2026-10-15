# The all-in-one ingestion pipeline: how it works and why

**What it is.** One command takes *anything* people send us during a disaster (a spreadsheet, a PDF bulletin, an RSS feed, a gauge telemetry file, a voice note, a pasted paragraph), works out what it is, prepares it the right way, checks every claim against our own registry of places and properties, stores it as **reviewable, time-stamped evidence** in Postgres, and then asks the team's frozen forecasting model how much each report can still be trusted *now*. The result is a plain report a person can read in a minute.

**Code:** [`pipeline/`](../pipeline) (Python, run locally). **How to run it:** [`pipeline/README.md`](../pipeline/README.md).

> What this is not. It does not decide what is true. Every claim lands as *unreviewed* evidence and waits for an analyst, the same way everything else in the system does. The model's output is a labelled second opinion, never a verdict (see "Honesty gates").

---

## 1. The architecture, mapped to your diagram

```
 file / feed / pasted text / audio
        │
 ① RECEIVE          keep the original bytes (hash-addressed), note the first time we saw it
        │
 ② JUDGE            what is this?  rules first (file signature, structure); Gemini only if unsure
        │
 ③ PREPROCESS       the path that kind needs: table reader · series reader · PDF/HTML/feed text · extractor
        │
 ④ UNDERSTAND       literal claims: place, property, value, unit, when, exact quote, or an explicit "abstain"
        │
 ⑤ VALIDATE         known place? tracked property? sane unit and range? not from the future? else → rejected with a reason
        │
 ⑥ STORE            append-only evidence in Postgres, waiting for review (dry-run by default)
        │
 ⑦ JUDGE FRESHNESS  rebuild what we knew at a moment → frozen Chronos-2 + heads → how long each report still applies
        │
 ⑧ REPORT           one readable page (Markdown) + a JSON twin; what needs a person, what was not understood
```

| Your diagram stage | Where it lives |
|---|---|
| 1. Inputs & processing: capture raw + first receipt time, input-type router, extraction & classification, validation | steps ①–⑤: `judge.py`, `readers.py`, `extraction.py`, `llm.py`, `validate.py` |
| 2. Arrival-aware append-only ledger, as-of builder | step ⑥ and the database we already have: immutable records/claims, `core.record_knowledge` (when *we* learned it), `analysis.claim_review_state_at(cutoff)`. `model_stage.fetch_rows` is the as-of builder |
| 3. Temporal/evidence analysis (series, causal windows, frozen Chronos-2, heads, conflicts, source dependence) | step ⑦: `model_stage.py` driving the team's package (`feelfree`) |
| 4. Calibration + outputs + immutable decision log | outputs in the report; the model's results are stored as labelled candidate rows in `analysis.assessment_versions` (append-only). Calibration is **not done yet** (see §6) |
| 5. Delayed evaluation / controlled adaptation | **not built.** Needs real outcomes and the benchmark. §8 says what it will take |

---

## 2. The judge: deciding what an input is

`judge.py` looks at the **bytes**, not the file extension:

| It sees | Judged as | Prepared by |
|---|---|---|
| `%PDF` | PDF report | text pulled out page by page (PyMuPDF), then the text extractor |
| ZIP with `xl/` | spreadsheet | openpyxl reader: sheets, header row, wide or long layout |
| RIFF/ID3/Ogg … | audio | preserved; needs transcription (see §5) |
| `<rss>` / `<feed>` | news feed | each item's title + body as its own document, publish date kept |
| `<html>` | text report | markup stripped, visible text read (layout and tables are not interpreted) |
| JSON that is a list of timestamped values | numeric stream | series reader |
| JSON that is a list of structured reports | structured JSON | table reader |
| CSV/TSV/`;`/`|` | spreadsheet | table reader |
| prose | text report | extractor |

Each decision records **kind, confidence, the reasons, the preprocessing plan, and what extra preprocessing it needs**, and all of that appears in the report ("What came in, and what the judge decided").

**Where Gemini is used for judging:** only when the rules are under 70 % sure. Gemini then sees a 2,500-character sample and may change *which path runs*; its confidence is capped at 90 % so it can never claim the certainty a file signature gives. If the call fails, the rule-based answer stands.

---

## 3. Preprocessing per kind (what "extra preprocessing" means here)

- **Tables.** Finds the header row; works out which column is the place, the time, the unit, the property; handles *wide* tables (one column per property) and *long* ones (a "property" column). Wordings come from [`synonyms.json`](../pipeline/signal_pipeline/synonyms.json), which a person can edit without touching code (e.g. "Beds free" → `capacity_remaining`, "Relief camp" → shelter).
  - If headers say nothing, it infers the property from the *values* and **says so in the report** ("inferred from values").
  - If no time zone is given, it assumes the incident's own zone and marks the time `inferred`. The assumption is recorded on the evidence.
  - If the rules cannot map the columns, Gemini may *suggest* a mapping; every suggested index and property is validated before use.
- **Numeric series.** Place/property/unit may live outside the records (`{"station": …, "unit": "ft", "readings": […]}`); they are lifted out. Units are converted to the registry's canonical unit with the database's own conversion factors (ft → m), and the original is kept.
- **Prose, PDFs, feeds.** Split into passages; the extractor proposes **literal quotes** (place, property, value, unit, time, exact span); the model package's own checks decide what is accepted. Negated, questioned or uncertain statements ("Road R12 is *not* closed", "unconfirmed") are stored as **unverified wording**, shown as such, never counted as an observed state.
- **Place matching is exact.** An unknown place is **rejected with a "did you mean…" suggestion**, never silently matched. If exactly one close alias exists it is stored as a *candidate* alias, for a person to confirm.

---

## 4. The Gemini (GCP) layer: where, when, and what it costs

| # | Use | When it runs | What stops it going wrong |
|---|---|---|---|
| 1 | Judge | rules < 70 % sure | confidence capped; can only pick a *path*, never a fact |
| 2 | Map columns | table headers do not say what a column is | every column index and property validated against the table and the registry |
| 3 | Extract claims from prose | `--llm` | model proposes quotes; the package checks an exact quote, place, number, unit and time, else rejects |

**It is opt-in (`--llm`) and off by default.** The rules-only extractor works with no network and no cost, and it handles the structured parts well; Gemini finds more claims in free prose (on our sample bulletin it found 8 claims, 2 in the news feed and 3 in the PDF, with none rejected).

Controls built in:
- Vertex AI with **your Application Default Credentials**; nothing secret is stored in the repo. Project and models come from `.env` (`GOOGLE_CLOUD_PROJECT`, `AI_MODEL_FAST`, `AI_MODEL_MAIN`).
- A **hard call budget** per run (`PIPELINE_LLM_MAX_CALLS`, default 60).
- An **on-disk cache** (`pipeline/.cache/llm.sqlite`): the same text is never sent twice.
- Prompts mark the content as untrusted data; the response is forced into a JSON schema; thinking is kept low so output is never truncated.
- **Privacy:** with `--llm` the *text* of the input is sent to Google Vertex AI for your project. Do not use it for material you may not send there. (All Gemini calls made while building this were on the simulated sample files.)

---

## 5. What else needs preprocessing (things I need from you or the team)

1. **Audio.** The pipeline preserves the file and reports "needs transcription". A speech-to-text step (Google Speech-to-Text or Gemini audio) is the missing piece; the transcript can then be fed in as text and goes through exactly the same checks, with uncertain speech marked unverified. *Want me to add it?*
2. **Scanned PDFs / images.** Only text-based PDFs are read. Scans need OCR (Document AI or Gemini vision). Not built.
3. **Place names.** Anything not in the incident registry is rejected. For a real incident someone must confirm aliases (the pipeline proposes candidates).
4. **Properties the model supports.** The model was built for 5 properties (water level, temperature, free shelter spaces, road status, shelter capacity status). We map our four relevant ones in [`model_registry.json`](../pipeline/signal_pipeline/model_registry.json). Anything else is simply not sent to the model and is counted in the report. A shelter that is "closed" has no model equivalent today.
5. **Cadence.** The forecaster wants a **15-minute grid** (48 points of context, at least 24 observed). Data that arrives hourly or irregularly gets *applicability* scores but **no forecast**, and the report says so.
6. **Time zones.** Sources that omit one are assumed to use the incident's zone and flagged `inferred`. A person should confirm per source.
7. **Source independence.** Today each source is assumed an independent origin. Two outlets repeating one wire would look like two confirmations. We need copy/origin metadata (the model has a place for it).

---

## 6. The model stage (step ⑦) and the honesty gates

What it does: for the incident, it takes the claims *we had learned by a cutoff time* (reviewed only, unless `--model-pending`), feeds them into the model's arrival-aware journal **at the moment we first knew them**, then asks, per place and property and source:

- how likely the latest report **still applies now**, and in 1 h / 6 h / 24 h (the "freshness curve");
- a **forecast** with an interval, for numeric series on the 15-minute grid;
- whether the picture has **conflicts** or has gone quiet (no fresh numeric sources).

Design choices:
- **Postgres stays the only record.** The model's journal is rebuilt from our database into a temporary folder every run, so it can never drift from us and there is nothing extra to back up or migrate.
- **No leakage.** A claim is fed only at its knowledge time, exactly like our "as known at" views.
- **Frozen weights.** Chronos-2 (pinned revision) plus the team's three small heads; nothing is trained here.

**Honesty gates, stated plainly:**
- The bundle has **no release verification** (`RELEASE_VERIFICATION.json` is missing) and was **trained on synthetic data only**; there is **no held-out benchmark yet**. So every output is labelled *candidate (bundle not release-verified)*.
- Stored results go to `analysis.assessment_versions` as `rule_version = 'model-shadow-v1'`, `calibration_status = 'uncalibrated'`, flags `model_candidate, not_release_verified, shadow_only`, and **`probability_current_state` left empty**. The database itself only allows that column for calibrated results, so the model cannot be mistaken for a verdict. Nothing in the app reads these rows to change an answer.
- Re-running with the same evidence and cutoff writes nothing new.
- Open question for the model team: on a single source with a flat or monotone series the applicability probabilities swing oddly (floor ≈ 1e-6; near 0 for the newest claim). With multiple sources they look sensible (0.5–1.0). I would like their read before we rely on it.

Measured locally on CPU: Chronos load ≈ 1 min; a whole dense incident ≈ 4 min.

---

## 7. Outputs you can read

Each run writes `pipeline/out/run-<time>.md` (for people) and `.json` (for programs):

1. **In one glance:** items, read, accepted, unverified, could not use, LLM calls.
2. **What needs a person:** unknown places (with suggestions), audio awaiting transcription, ambiguous items.
3. **What came in and what the judge decided:** per file: kind, confidence, who decided (rules or LLM), the plan, every claim with its checks/assumptions, and every rejection with a reason and the exact excerpt.
4. **What the model said:** a table per place/source: *still applies now / +1 h / +6 h / +24 h*, forecast with interval, "losing relevance" flag, plus conflicts, what was not sent and why, and the independence caveat.

Dry-run is the default. `--commit` is what writes.

---

## 8. Local first, Cloud Run later: my recommendation

**Run it locally now** (that is what is built and tested). It needs the Docker Postgres, your `.env`, and optionally gcloud ADC for Gemini.

**Cloud Run later: yes, but as a *Cloud Run Job*, not the web service.** Reasons:
- It is batch work (ingest → store → judge), not a request/response API; a Job with Cloud Scheduler (or triggered per upload) fits and costs nothing when idle.
- The model needs a heavy image (torch + Chronos weights ≈ several GB) and ~1 min cold start. Keep it out of the existing Node service so the app deploy stays small and fast.
- Make the model stage **optional** in the Job (`--model`), so ingestion keeps working if the model image is not available.
- Database: Cloud SQL via the connector/Auth Proxy; the pipeline already reads everything from environment variables (`FT_DB_*`, `GOOGLE_CLOUD_*`), so the same code runs unchanged. Gemini would use the Job's service account instead of your ADC.
- Not done: a Dockerfile and the Job config. I have not written an image I cannot test here. Upload handling (drop a file in a bucket → trigger the Job) is the natural front door, and should come after the review workflow in the app shows what lands.

The existing deploy rule stands: nothing deploys from this branch; it goes through `bugbounty`.

---

## 9. What is real, what is simulated, what is missing

- **Real and tested:** the reading, judging, validation and storage paths (27 tests, including a scratch-database integration test and an end-to-end model-stage test using the analytic fixture); Chronos run on a real series and on the full simulated incident.
- **Simulated:** the sample inputs in `pipeline/samples/` (fictional places, generated by `make_samples.py`) and the incident data the simulator produces. No real disaster feeds are connected yet.
- **Not built:** audio transcription, OCR, live feed polling/scheduling, stage 5 (delayed evaluation and retraining, which needs real outcomes and the benchmark), calibration, a UI for any of this, a Dockerfile.
- **Database:** no schema changes. The pipeline only inserts rows through the existing roles (`ft_collector`, `ft_admin`, `ft_engine`).

## 10. Questions for the model team (Shaunak)

1. A bulk-history call, so we need not rebuild the journal per run.
2. What exactly `received_at` should mean for archive data versus live.
3. Whether the property registry can grow past the five (road, shelter, water level, free spaces, capacity).
4. Behaviour of the heads on a single-source, flat or monotone series (§6).
5. The benchmark and release stamp: until they exist the stage stays shadow-only.
