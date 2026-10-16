# The unified ingestion pipeline: how it works, how to see it, and how the models are deployed

**What it is.** One pipeline takes *anything* people send during a disaster (a spreadsheet, a PDF bulletin, a news feed, a series of gauge readings, a spoken voice note, a pasted paragraph), works out what it is, prepares it the right way, has Gemini read the free text and speech, checks every claim against our registry of places and properties, stores it as **reviewable, time-stamped evidence**, and then asks Chronos-2 and the team's freshness networks how long each report keeps applying. The website's **Model pipeline** page draws all of it, step by step.

**Code:** [`pipeline/`](../pipeline). **Run it:** [`pipeline/README.md`](../pipeline/README.md). **See it:** the *Model pipeline* page (sidebar, for everyone).

> What this is not: it does not decide what is true. Every claim lands as *unreviewed* evidence and waits for a person. The model's output is a labelled second opinion, never a verdict (§6).

---

## 1. The ten stages (each is a card on the page)

```
 file / feed / series / pasted text / voice note
   1 RECEIVE      keep the original bytes (hashed) and the first moment we saw them                    rules
   2 JUDGE        what is this? from the file itself, not its name                                      rules, Gemini only if unsure
   3 PREPROCESS   the path that kind needs: table, series, PDF/HTML/feed text, speech                   rules
   4 UNDERSTAND   Gemini proposes claims as exact quotes; Gemini transcribes speech                     Gemini
   5 VALIDATE     known place? tracked property? known unit? sane value? not from the future?           rules
   6 LEDGER       append-only evidence, waiting for review (a dry run writes nothing)                   rules
   7 COMPARE      deterministic: direct conflict / only a time difference / correction / copy          rules
   8 FORECAST     Chronos-2 (frozen) projects numeric series on a 15-minute grid                        Chronos-2
   9 FRESHNESS    48 facts per report -> 3 small networks -> how long it keeps applying                 freshness networks
  10 REPORT       Markdown, JSON, PDF and a run trace; what still needs a person                        a person
```

| Your diagram | Where it lives |
|---|---|
| 1. Inputs and processing: capture raw + first receipt time, router, extraction and classification, validation | stages 1–5: `judge.py`, `readers.py`, `stt.py`, `extraction.py`, `llm.py`, `validate.py` |
| 2. Append-only evidence ledger, as-of builder | stage 6 and the database we already have (`core.record_knowledge`, `analysis.claim_review_state_at`); `model_stage.fetch_rows` is the as-of builder |
| 3. Temporal and evidence analysis | stages 7–9: `model_stage.py` driving the team's `feelfree` package |
| 4. Outputs and decision log | stage 10, plus labelled candidate rows in `analysis.assessment_versions` when run with `--commit` |
| 5. Delayed evaluation, controlled adaptation | **not built**; needs real outcomes and the benchmark |

---

## 2. Judging and preparing an input

`judge.py` reads the **bytes**: a PDF signature, a zip with `xl/`, an audio header, `<rss>`, JSON with timestamped values, delimited text, prose. Each decision records kind, confidence, reasons, the preparation plan and who decided. Gemini is asked only when the rules are under 70 % sure, and its confidence is capped at 90 %.

Preparation per kind: tables (header row, wide or long layout, editable wordings in `synonyms.json`), series (place and unit may sit outside the records; units converted with the database's own factors), text/PDF/feeds (split into passages, one claim per quote), speech (§3). An unknown place is **rejected with a "did you mean" suggestion**, never silently matched. A guessed time zone is flagged `inferred`.

## 3. Speech to text (new)

A voice note is transcribed by **Gemini's native audio understanding**: the recording goes to the model with `types.Part.from_bytes`, exactly the technique the KSP datathon platform's `AudioExtractor` uses, so there is no separate speech service and Indian languages work in the same call. The transcript then goes through **the same checks as typed text**:

- the transcriber writes what it hears and marks anything it cannot make out as `[unclear]`; a claim touching an unclear stretch becomes **unverified**, and every claim from speech carries a `from_speech` flag;
- the place must still match the registry. Speech recognition mishears names: in a real run Gemini heard "Mainao river gauge" as "Meenachil river gauge", and the claim was not accepted. That is the safety net working, and the page shows it;
- the recording is preserved byte for byte; a failed transcription is shown as a reason, never skipped silently.
- Technical note: Vertex rejects a JSON response schema together with audio input, so the answer is plain text (a `LANGUAGE:` line, then one sentence per line).

## 4. The Gemini layer: where, when, cost

| Use | Runs when | What stops it going wrong |
|---|---|---|
| Judge | rules unsure | confidence capped; picks a *path*, never a fact |
| Map columns | headers do not say what a column is | every index and property validated |
| Extract claims | `--llm` | the quote must be in the source; place, unit, time checked by our code |
| Transcribe speech | `--llm` with a recording | `[unclear]` marking; same checks as text |

Opt-in (`--llm`), with your Application Default Credentials, a hard call budget (`PIPELINE_LLM_MAX_CALLS`, default 60) and an on-disk cache (`--fresh` ignores it for a fully measured run). Every call is logged with model, tokens and latency and appears on the page. **With `--llm` the text and audio of the inputs go to Google Vertex AI for your project.** (All calls made while building this were on simulated samples.)

---

## 5. What the page shows, and how to read it

Pick a stage card (or press **Walk me through it**). Each stage shows *what it does*, *what keeps it honest*, and the evidence:

| Stage | You see |
|---|---|
| Receive / Judge / Preprocess | every input with size, fingerprint, what it was judged as and why, who decided (rules or Gemini), the steps taken |
| Understand | Gemini calls by purpose (model, tokens, time), proposals vs accepted, and the **transcript with the sentences that became claims highlighted** |
| Validate | accepted / unverified / could not use, per input, each with its reason and the quote; "did you mean" for unknown places |
| Ledger | what would be stored (dry run) or was stored, and what happens next |
| Compare | how reports relate (different times, conflicts, copies), in plain words |
| Forecast | per place and property: the readings we held and Chronos-2's median and band; a clear reason when there is no forecast |
| Freshness | per source: the chance its latest report still applies now, to 24 h ahead; the pale area is where the three networks disagree; toggle to see all three |
| Report | what still needs a person; the PDF |

## 6. The model stage and the honesty gates

Parts, as they really are in the bundle:

1. a **deterministic comparison layer** classifies how reports about the same thing relate (direct conflict, time difference, correction, compatible, dependent);
2. **Chronos-2** (frozen, pinned revision) forecasts numeric series on a 15-minute grid;
3. **48 engineered facts** per report (age, delays, cadence, trend, forecast movement and width, conflict and independence counts, the source's past record, extraction score);
4. **three small MLPs** (one design, trained separately: `member_00..02`) each draw a freshness curve; their disagreement is the uncertainty.

Honesty gates: the bundle has no release stamp and its heads were trained on synthetic data only, with calibration `not_fitted`. Every result is a labelled **candidate**, shown beside the rules. Stored results go to `analysis.assessment_versions` as `model-shadow-v1`, `uncalibrated`, with `probability_current_state` empty (the schema only allows it for calibrated results). **A dry run shows the model the run's own new readings (preview rows) and writes nothing**; a committed run reads them back from the database. Open question for the model team: on single-source flat or rising series the applicability scores can fall oddly low. **Seen in the recorded run (one run, not a verdict on the model):** the incident's own gauge readings stop on 14 Oct at 2.16 m (receding from an 8.3 m peak); the sample series, a day later, rises from 5.5 to 7.08 m. Chronos-2 forecasts it sensibly (7.06 m in an hour, band 6.6-7.4 m; 7.0 m in 24 h, band 5.8-10.3 m). The freshness networks, though, rate the newest 7.08 m reading as dropping below 50% after 15 minutes, while a day-old 2.16 m report scores 74% for the next 24 hours. A rule-based age check would say the reverse. This is the abrupt-change case, and the clearest reason the scores stay beside the rules and labelled as experimental; it belongs in the evaluation against simulator ground truth.

## 7. Outputs

Each run writes to `pipeline/out/`: a Markdown report, a JSON report, a **run trace** (`*.trace.json`, every stage, item, Gemini call, curve and forecast, which the page draws), and with `--pdf` a PDF (HTML rendered with `xhtml2pdf`, the approach from the KSP platform). `--publish` copies the trace and PDF into `frontend/public/pipeline-runs/` so the page offers them.

---

## 8. How the models are deployed

The site has two halves and the models must not slow either down.

| | What runs | Where |
|---|---|---|
| **Now (the demo)** | The full pipeline runs once on a laptop with the real Gemini and the real Chronos-2. The result is a **run trace** shipped with the website as static files. The *Model pipeline* page draws it. | Vercel (static files). No model server, no cost, nothing to break during judging. The page says it is a recorded run on simulated inputs. |
| **Next (live ingestion)** | The pipeline runs as a **Cloud Run Job**: an image with Python, the `feelfree` package, torch and the Chronos-2 weights baked in (several GB, about one minute to load), triggered by Cloud Scheduler or an upload. It reads and writes the database through the Cloud SQL connector and writes a new trace. Gemini uses the Job's service account on Vertex. | Separate from the Node service so the app stays small and fast. The model stage is optional (`--model`), so ingestion still works if it is off. |
| **Later (on demand)** | A small authenticated service (FastAPI, which the model package already ships) that a "Run now" button calls. Needs a warm instance, so it costs money; worth it only once the benchmark supports using the scores. | Cloud Run service with a minimum instance. |

Gemini is always the same: Vertex AI with a service account, never a key in the repo. Not done: the Job's Dockerfile and config (I have not shipped an image I cannot test here). Nothing deploys from this branch; releases go through `bugbounty`.

---

## 9. Real, simulated, missing

- **Real and tested:** all ten stages; speech-to-text on a real spoken recording (Windows text-to-speech, transcribed by Gemini); Chronos-2 on the real series; the trace, the PDF and the page (35 pipeline tests, 73 frontend tests, plus the scratch-database integration tests).
- **Simulated:** every input and incident (`pipeline/samples/`, the simulator); the spoken sample is synthetic speech about fictional places. No real disaster data.
- **Not built:** OCR for scanned PDFs, live feed polling, stage 5 (delayed evaluation), calibration, a graph layer for source dependence and area evidence quality, the Cloud Run Job image.
- **Database:** no schema change. Rows only, through the existing roles.

## 10. Needed from the model team

1. A bulk-history call, so the journal need not be rebuilt every run.
2. What `received_at` should mean for archive data versus live.
3. A wider property registry than the five it was built for.
4. Behaviour of the networks on a single-source, flat or rising series.
5. The held-out benchmark and release stamp: until they exist the stage stays shadow-only.
