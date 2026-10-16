# Google services for the functions layer: what exists, what it costs, what to build

**Checked:** 15 October 2026, against official Google pages only (ai.google.dev, docs.cloud.google.com,
cloud.google.com, developers.google.com, developer.android.com, firebase.google.com, developer.chrome.com,
support.google.com). Each claim links its page; "last updated" is the page footer on the day checked.
Databases and storage are out of scope, as asked.

**How to read the status column.** *GA/Stable* means the page says so. *Preview* means pre-GA terms, no SLA, can
change. *Not stated* means the page gives no stage and I have not guessed. Prices are USD list prices, before
free credits or savings plans. **Unverified** marks anything I could not confirm on an official page.

**Naming note.** The Vertex AI docs now title themselves "Agent Platform" / "Gemini Enterprise Agent Platform"
(pricing page, model page URLs). The `google-genai` SDK with `vertexai=True`, as used in the KSP repo, is still the
documented route; only the branding changed.

---

## 0. What the two repos already tell us

**FeelFree (this repo).** The hard parts are already decided and partly built: immutable raw records, typed claims,
observation age vs delivery delay, declared vs verified origin (copy detection), lifecycle (`update/cancel/expiry !=
all-clear`), no universal trust percentage, replay cutoffs, and a responder field-draft queue
([master-handoff](../handoff/master-handoff.md), [feature register](../feature-register.md)). Still *designed only*:
real text extraction for unstructured sources, hazard-aware freshness thresholds, the DART 21418 baselines, the
assessment engine. So Google services should **feed claims into the existing evidence model**. They should not
replace it with a model's opinion.

**Team-Moov/Datathon-KSP (your earlier GCP project).** Reusable patterns, checked in the code:

- `backend/app/core/vertex_ai_client.py` has one memoized `genai.Client(vertexai=True, project, location)` and a
  `resilient_vertex_call` that retries only 429 and 5xx with exponential backoff. It raises `AiUnavailableError`, so
  deterministic output still ships when the model is down. This matches the Vertex guidance that a 429 under Standard
  PayGo is temporary contention, not a hard quota
  ([Standard PayGo](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/dynamic-shared-quota)). Copy this
  pattern as it is.
- `gemini_nlp.py` uses `response_mime_type="application/json"` **with no schema** and parses defensively. For
  FeelFree, pass a real JSON Schema (see §1.3). A bare MIME type gives you JSON, but not your JSON.
- Models pinned there are `gemini-2.5-flash`, `gemini-2.5-flash-lite` and `gemini-live-2.5-flash-native-audio`
  (us-central1). The `.env.example` still has `gemini-2.0-flash-live-preview-04-09`, which the repo's own config
  comment says now fails with a 1008 error, and 2.0 Flash is listed as shut down
  ([models](https://ai.google.dev/gemini-api/docs/models)). Don't carry those IDs over; see §1.1.
- `core/ocr/`, `core/pdf/` and `core/nlp/` sit behind provider interfaces (Zia, local, Gemini). Use the same
  provider-interface shape here, so the simulator's `simulated_extraction` can be swapped for a real extractor.

---

## 1. Gemini models

### 1.1 Which models matter (Developer API IDs; Vertex lists the same family)

Source: [models list](https://ai.google.dev/gemini-api/docs/models) (updated 2026-10-13) and the per-model pages linked.

| Model | ID | Status | In → out | Context / max out | Notes for us |
|---|---|---|---|---|---|
| Gemini 3.8 Flash | `gemini-3.8-flash` | Stable; **Vertex: GA, released 2 Sep 2026** | text, image, video, audio, PDF → text | 1,048,576 / 65,536 | Workhorse. Structured outputs, function calling, Search + Maps grounding, caching, Batch, Flex/Priority. Thinking low/med/high (`minimal` errors). **No Live API.** [page](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [Vertex page](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/3-8-flash) |
| Gemini 3.5 Flash-Lite | `gemini-3.5-flash-lite` | Stable | same → text | 1,048,576 / 65,536 | Cheap triage and bulk extraction. Same tool set. [page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) |
| Gemini 4 Argon | `gemini-4-argon` | Stable | same → text | 1M shared in+out; 65,536 out (up to 1M with long decode) | Flagship reasoning. Implicit caching only. Analyst deep-dives only. [page](https://ai.google.dev/gemini-api/docs/models/gemini-4-argon) |
| Gemini 3.8 Live | `gemini-3.8-live` | Stable (page updated 2026-09-15) | text, image, audio, video → text + audio | 131,072 / 65,536 | Real-time voice. Function calling (non-blocking by default), Search grounding. **No Maps grounding, no structured outputs.** [page](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-live) |
| Gemini 3.5 Transcribe | `gemini-3.5-transcribe`, `-live` | Not stated on its page (list says Stable) | audio → text + word annotations | files ≤1 h (≤30 min with diarization/timestamps); live 10 min/session | 85+ languages incl. **hi-IN, kn-IN, ja-JP**, code-mixing. Diarization up to 8 speakers, files only. No Batch/Flex. [page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-transcribe) |
| Gemini 3.5 Live Translate | `gemini-3.5-live-translate-preview` | **Preview** | audio → audio + transcript | 131,072 / 65,536 | hi/kn/ja supported. Audio-only input, PCM 16 kHz. Known issues with accents and background leakage. [page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-live-translate-preview), [guide](https://ai.google.dev/gemini-api/docs/live-api/live-translate) |
| Gemini 2.5 Flash / Flash-Lite / Pro | `gemini-2.5-*` | "not deprecated, remain available to users who used them previously" | | | What KSP uses. Fine for a fallback; don't start new work on them. |
| Gemini 2.5 Flash native audio | `gemini-2.5-flash-native-audio-preview-12-2025` | Preview | | | Vertex has a "Migrate from 2.5 Flash Live to 3.8 Live" guide. Move to 3.8 Live. |
| Gemini Embedding 2 | `gemini-embedding-2` | **Stable** per the [embeddings page](https://ai.google.dev/gemini-api/docs/embeddings) (the models list shows a `-preview` ID) | text, image, audio, video, PDF → vector | 8,192 in; 128–3072 dims | 100+ languages; $0.20/1M text tokens, $0.00012/image (batch half). No `task_type` (instructions go in the prompt). For copy detection, see [graph-and-semantic-features.md](graph-and-semantic-features.md). |

**Unverified / conflicting:** the Vertex model page for 3.8 Flash lists availability as *global, `us`, `eu`* only, with
ML processing in `us`/`eu`. But the [Vertex locations page](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/locations)
(2026-10-14) lists 3.8 Flash under asia-south1 (Mumbai) and asia-northeast1 (Tokyo). The locations page also says
single-region endpoints "don't guarantee data residency or in-region ML processing." **Do not promise India- or
Japan-resident processing** until you've run a test call against those regions and confirmed it.

### 1.2 Pricing (per 1M tokens, paid tier)

Developer API: [pricing](https://ai.google.dev/gemini-api/docs/pricing) (2026-10-14). Vertex:
[Agent Platform pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing).

| Model | Input | Output | Batch (in/out) | Free tier (Dev API) |
|---|---|---|---|---|
| 3.8 Flash | $0.75 | $3.75 | $0.375 / $1.875 | Yes |
| 3.5 Flash-Lite | $0.30 (all modalities) | $2.50 | $0.15 / $1.25 | Yes |
| 4 Argon | $2.00 (through 30 Nov 2026) | $10.00 | $1.00 / $5.00 | No |
| 3.8 Live | $0.75 text, $3.00 audio (≈$0.005/min), $1.00 image/video | $4.50 text, $12.00 audio (≈$0.018/min) | n/a | Yes |
| 3.5 Transcribe Live | $3.50 audio (≈$0.005/min) | $21.00 (≈$0.004/min text) | n/a | Yes |
| 3.5 Live Translate | ≈$0.0053/min audio | ≈$0.0315/min audio | n/a | Yes |

- **Price change you must plan for:** on Vertex, the 3.8/3.7/3.6 Flash prices are "introductory … through
  December 31, 2026", then **$1.50 / $7.50** from 1 Jan 2027. Argon's $2 is dated "through November 30, 2026". The
  Dev API page also mentions scheduled increases on 1 Dec 2026 and 1 Jan 2027.
- On Vertex, Argon and Flash-Lite are about **10% dearer on non-global endpoints** (Argon $2.20, Flash-Lite
  $0.33). Vertex bills only 200 responses.
- **Grounding with Google Search** (Gemini 3+/4): 5,000 queries/month free, then **$14 per 1,000 queries**. One prompt
  can trigger several queries. **Maps grounding:** same, 5,000 free, then $14/1,000.
- **PDF tokens:** 258 tokens/page, and for Gemini 3+ the PDF's embedded text tokens are not billed
  ([document processing](https://ai.google.dev/gemini-api/docs/document-processing)). A page through 3.8 Flash is
  therefore about $0.0002 of input, against $0.0015 for Document AI OCR (§2).
- **Audio:** 32 tokens/second, so 1,920 tokens/minute. Up to 9.5 h per prompt; inline requests are capped at 20 MB
  ([audio](https://ai.google.dev/gemini-api/docs/audio)).
- **Images:** 258 tokens for images ≤384 px; larger images are tiled at 258 tokens per 768² tile. Up to 3,600 images per
  request (Dev API) or 3,000 on Vertex. Bounding boxes and segmentation masks come back normalised to 0–1000
  ([image understanding](https://ai.google.dev/gemini-api/docs/image-understanding)). The page does not mention EXIF.

**Worked example:** 10,000 social posts at about 500 tokens in and 300 out through 3.5 Flash-Lite cost about $1.50 + $7.50 = **$9**,
or half that with Batch.

### 1.3 Limits

- **Developer API rate limits** are not published as a table any more. The page says to see them in AI Studio, plus a
  spend cap per rolling 10 minutes: Tier 1 $10, Tier 2 $50, Tier 3 $200
  ([rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)). **A Tier 1 key will throttle a demo that
  batch-extracts a big backlog.** Use the Batch API for backfill.
- **Vertex Standard PayGo:** an org-level priority threshold by usage tier, e.g. Flash/Flash-Lite Tier 1 = 2M TPM, Pro/Argon
  Tier 1 = 500k TPM. Traffic above it is served best-effort. Google recommends the `global` endpoint for headroom,
  which conflicts with any regional-processing goal
  ([Standard PayGo](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/dynamic-shared-quota)).
- **Vertex 3.8 Flash input caps:** 3,000 PDFs per prompt, 3,000 pages and 50 MB per PDF; one audio file of up to about 8.4 h;
  video up to about 45 min with audio; images 7 MB inline or 30 MB from GCS.
- **Live sessions:** audio-only **15 min**, audio+video **2 min**, unless you use session management (compression or
  resumption, documented separately). Context is 128k for native-audio models and 32k for others. 99 languages, including
  `hi`, `kn`, `ja` ([live guide](https://ai.google.dev/gemini-api/docs/live-guide)). Browser clients should use
  **ephemeral tokens**, not API keys ([Live API](https://ai.google.dev/gemini-api/docs/live)). The page does not state
  concurrent session limits (**unverified**).

### 1.4 Structured output

[structured output](https://ai.google.dev/gemini-api/docs/structured-output) (2026-10-13). Accepts a JSON Schema
subset (Pydantic and Zod also work): `enum`, `format`, `minimum/maximum`, `required`, `additionalProperties`,
`prefixItems`, `min/maxItems`, nullable through a type array. Output is "syntactically correct JSON", but Google says to
**validate values yourself**. Very large or deeply nested schemas may be rejected. Combining structured output with
tools (Search, URL context, function calling) is **Preview and Gemini 3+ only**. Live does not support structured
output.

### 1.5 Terms that affect a public product

From the [Gemini API terms](https://ai.google.dev/gemini-api/terms) (effective 23 Mar 2026):

- **Unpaid tier content is used to improve Google products and may be read by human reviewers.** Google says not to
  send sensitive or personal data there. Citizen reports, voice notes and photos of people must go through a **paid** key
  or Vertex.
- **You must be 18+, and you may not offer API clients "directed at or likely to be accessed by" under-18s.** A
  general-public disaster app is plausibly accessed by minors. These are the *Developer API* terms. I did **not**
  verify whether Vertex (Google Cloud terms) carries the same clause. **Check this before building the public view on
  the Gemini API.** The safer design keeps model calls server-side, with the public seeing only reviewed or derived
  output.
- The Services must not be relied on for medical, legal or financial advice. There is no general emergency-use ban, but
  the "safety-critical" language covers Robotics models only. Keep the human-in-the-loop framing your docs already
  require.

---

## 2. PDF and document reading

| Option | Status | Hindi / Kannada / Japanese | Limits | Price | Fit |
|---|---|---|---|---|---|
| **Gemini native PDF** | GA (through the models) | Not language-listed; multimodal | 1,000 pages, 50 MB (Dev API); Files API keeps files 48 h | about $0.0002/page input on 3.8 Flash | All three; default extractor |
| Document AI **Enterprise OCR** | GA | Yes / **Yes** / Yes | online 15 pages (30 imageless), batch 500; 40 MB online, 1 GB batch | first 1,000 free, then **$1.50/1,000 pages** | Analysts: when you need page coordinates for audit |
| Document AI **Layout Parser** | GA (some Gemini-backed versions Preview) | Yes / Yes / Yes | 15 / 500 pages; also DOCX, PPTX, XLSX, HTML | $10/1,000 pages | Analysts: chunking long bulletins |
| Document AI **Form Parser** | GA | Yes / **No** / Yes | 15 / 100 pages | $30/1,000 pages | ICS-209 (US English) only if Gemini proves unreliable |
| Document AI **Custom Extractor** | GA | Yes / No / Yes, **but generative extraction is "only English officially"** | 15 / 200 pages | $30/1,000 pages | Skip |

Sources: [processor list](https://docs.cloud.google.com/document-ai/docs/processors-list),
[limits](https://docs.cloud.google.com/document-ai/limits), [pricing](https://cloud.google.com/document-ai/pricing)
(read from the downloaded page; the Form Parser example "$30 / 1,000 pages" confirms the unit).

**Recommendation:** send ICS-209s, bulletins and scanned PDFs to Gemini 3.8 Flash with a schema that returns each
claim *plus a verbatim quote and page number*. Then check the quote is actually in the text. That check is your
anti-hallucination guard, and it is cheaper than Document AI. Use Enterprise OCR only when an analyst needs bounding
boxes as evidence, or for Kannada scans if Gemini's reading proves weak. That is a test you have to run; I found no
official accuracy comparison.

---

## 3. Speech and translation (Hindi, Kannada, Japanese)

### Speech-to-Text V2, Chirp 3

[Chirp 3](https://docs.cloud.google.com/speech-to-text/docs/models/chirp-3) (2026-10-09):

- **GA for hi-IN and ja-JP**, both with diarization. **kn-IN is Preview** and not listed for diarization.
- GA regions are only the `us` and `eu` multi-regions; more are "planned". Streaming, sync (under 1 min) and batch (up
  to 1 h, or 20 min with word timestamps) are all supported. There is a denoiser, up to 1,000 adaptation phrases, and
  language-agnostic mode. No word-level confidence.
- [Language table](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages): chirp_2
  covers all three in asia-southeast1 and europe-west4. Kannada has **no telephony model**.
- **Price** ([pricing](https://cloud.google.com/speech-to-text/pricing)): V2 standard recognition, which covers `chirp`,
  is **$0.016/min** for the first 500k min. Dynamic batch is **$0.003/min**. The page's "Standard" list names `chirp`
  but not `chirp_3` explicitly, so **Chirp 3's exact SKU is unverified**.

### Gemini 3.5 Transcribe vs Chirp 3

Transcribe lists hi/kn/ja without a Preview caveat on Kannada and handles code-mixed speech, which is common in Indian
voice notes. File price is not on its model page. The Live variant is about $0.005/min in plus $0.004/min out. **Recommendation:**
Transcribe for voice messages; Chirp 3 only if you need streaming captions in the `us`/`eu` regions. Either way, keep the
original-language transcript as the evidence and treat any translation as a derived field.

### Cloud Translation

[languages](https://docs.cloud.google.com/translate/docs/languages) (2026-10-09): hi, kn and ja all supported by
NMT, **Translation LLM** ("official support") and Adaptive Translation. Price
([pricing](https://cloud.google.com/translate/pricing)): NMT **$20 per 1M characters** after the first 500k free each month (a $10 credit);
Translation LLM **$10 per 1M in + $10 per 1M out**; Adaptive $25 + $25. Document translation is metered per page.

### Live voice

3.8 Live supports `hi`, `kn`, `ja`. Live Translate (Preview) gives two-way speech translation. Fit: **responders**
(hands-free "what changed near me?") and **public** (ask in Kannada, hear the answer in Kannada). Hard caps are 15-minute
audio sessions and 2 minutes with video.

---

## 4. Weather, flood, maps and geospatial

### Google Maps Platform Weather API

[overview](https://developers.google.com/maps/documentation/weather/overview),
[coverage](https://developers.google.com/maps/documentation/weather/coverage),
[alerts](https://developers.google.com/maps/documentation/weather/weather-alerts) (all 2026-10-08). Launch stage
**not stated**. It offers current conditions, 240 h hourly forecast, 10-day daily forecast, 24 h hourly history, and
public alerts.

| Country | Conditions / forecast / history | Public alerts |
|---|---|---|
| US | Yes | Yes (NWS, **US National Tsunami Warning Center**) |
| Japan | **No** | Yes (JMA) |
| India | Yes | **No** (IMD not listed) |

Alerts carry CAP-style `severity`, `certainty`, `urgency`, `startTime`, `expirationTime` (nullable), GeoJSON
`polygon`, `instruction` and `dataSource`. Google says it does **not** guarantee update timing, and attribution is required.
Price: **$0.15 per 1,000 calls** after 10,000 free a month
([Maps pricing](https://developers.google.com/maps/billing-and-pricing/pricing); India has separate pricing).

### Flood Forecasting API

[overview](https://developers.google.com/flood-forecasting) (2026-01-12),
[REST](https://developers.google.com/flood-forecasting/rest),
[countries](https://support.google.com/flood-hub/answer/16508958):

- **Pilot with a waitlist. Free, CC BY 4.0.** You need approval before your Cloud project can call it. The discovery
  document returned 403 without a key, so I could not read the response schemas (**unverified fields**).
- Methods: `gauges.searchGaugesByArea`, `gauges.queryGaugeForecasts`, `floodStatus.searchLatestFloodStatusByArea`,
  `significantEvents.search`, `flashFloods.search`, `serializedPolygons.get`.
- Coverage: **India yes, US yes, Japan no.** The page does not say whether flash-flood coverage differs from riverine.
- **Action: join the waitlist today.** Approval time is not stated. If you aren't approved by the demo, use saved Flood Hub
  examples or the simulator.

### Maps grounding and Maps Grounding Lite

- **Gemini Maps grounding:** "only English prompts and responses", off by default, 5,000 free then $14/1,000. Strict
  attribution rules: sources must sit next to the claim, Google Maps text unaltered, `translate="no"`
  ([maps grounding](https://ai.google.dev/gemini-api/docs/maps-grounding)). Status not stated.
- **Maps Grounding Lite**, an MCP server at `mapstools.googleapis.com/mcp`: search places, weather, distance-only
  routes, resolve names and URLs. 300 QPM. Pricing per underlying SKU; Grounding Lite SKU $7/1,000 after 10,000 free.
  Terms forbid LLMs that train on or cache Maps content
  ([Grounding Lite](https://developers.google.com/maps/ai/grounding-lite)). Status not stated.
- **Deterministic APIs:** Geocoding $5/1,000 (10k free), Compute Routes Essentials $5/1,000 (10k free), Pro $10,
  Places Text Search Pro $32/1,000 (5k free), Dynamic Maps $7/1,000 (10k free).

### Earth Engine (wildfire context)

The [FIRMS](https://developers.google.com/earth-engine/datasets/catalog/FIRMS) catalog is daily, 1 km, from NASA LANCE,
and labelled "not considered to be of science quality". Earth Engine needs a registered Cloud project; noncommercial
projects get the free Community tier ([access](https://developers.google.com/earth-engine/guides/access)). Good for
analysts' perimeter context, but the 1 km daily cadence is too coarse to stand in for a current perimeter. Show it as
dated context, never as current.

---

## 5. Safety: Model Armor

[overview](https://docs.cloud.google.com/model-armor/overview) (2026-10-13),
[pricing](https://cloud.google.com/security-command-center/pricing):

- **Filters:** prompt injection and jailbreak (inputs under 3 words return `NO_MATCH_FOUND`); Responsible AI categories;
  CSAM (always on); Sensitive Data Protection (basic or advanced, no extra charge); malicious URLs (first 256 URLs).
  It screens **PDF, CSV, TXT, Word, PowerPoint and Excel up to 4 MB**. Image screening is **Preview**, US/EU only.
- **Languages tested:** English, Japanese and seven others. **Hindi and Kannada are not listed** ("may work with varying
  quality").
- **Price:** standalone, **2M tokens/month free, then $0.10 per 1M tokens.**
- The overall launch stage is not stated (**unverified**).
- **Fit:** everything untrusted (social posts, PDFs, voice transcripts) before it reaches a model that has tools.
  This directly serves [ai_agent_security.md](../../ai_agent_security.md). It is not a substitute for your own
  output validation, and it is **weak on Kannada and Hindi by Google's own statement**. Add your own checks, e.g. a
  red-team set in [adverserial_tests.md](../../adverserial_tests.md) in those languages.
- ShieldGemma 2 is an open-weights alternative you could run yourself ([Gemma docs](https://ai.google.dev/gemma/docs)).

---

## 6. Offline and on-device (responders with no signal)

| Option | Status | What it can do | Hindi / Kannada / Japanese | Limits |
|---|---|---|---|---|
| **Gemma 4 E2B / E4B** (open weights) | Released (date not stated) | text + image + video; **native audio on E2B, E4B and 12B**; 128k context | "over 140 languages"; hi/kn/ja not individually confirmed | mobile about 1.1 GB (E2B) / 2.5 GB (E4B); runs on LiteRT-LM, llama.cpp, MLX ([Gemma 4](https://ai.google.dev/gemma/docs/core)) |
| **ML Kit GenAI** (Gemini Nano via AICore, Android) | Prompt, Summarize, Image Description: **Beta**; Speech Recognition: **Alpha**; Prompt structured output: Alpha | on-device prompts, image descriptions, speech-to-text | languages not listed | specific devices only; **foreground app only**; battery quota ([ML Kit GenAI](https://developers.google.com/ml-kit/genai)) |
| **ML Kit Translation** | Not stated | offline text translation | hi, kn, ja listed ([languages](https://developers.google.com/ml-kit/language/translation/translation-language-support)) | per-language model download (size not stated) |
| **Firebase AI Logic hybrid** | Not stated | `PREFER_ON_DEVICE` / `ONLY_ON_DEVICE` / cloud fallback | | Web: Chrome 139+ desktop only, single-turn, 9,216 tokens, text+image only, **no audio/PDF/tools** ([hybrid](https://firebase.google.com/docs/ai-logic/hybrid-on-device-inference)) |
| **Chrome built-in Translator / Language Detector** | "Chrome 138 stable" | in-browser translation | not stated | The page has conflicting dates (header 2025, footer 2024), so **treat as possibly stale** ([built-in APIs](https://developer.chrome.com/docs/ai/built-in-apis)) |

**Recommendation:** for responders, on-device **Gemma 4 E2B** turns a voice note into a *draft claim* offline,
queued in your existing field-draft queue and re-extracted in the cloud on sync, with the offline version kept as its
own record. Use ML Kit translation for offline display. Keep it to a demo on one Android device; it is not a fleet
feature in 36 hours.

---

## 7. Forecasting in BigQuery

[forecasting overview](https://docs.cloud.google.com/bigquery/docs/forecasting-overview),
[AI.FORECAST](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/bigqueryml-syntax-ai-forecast),
[TimesFM](https://docs.cloud.google.com/bigquery/docs/timesfm-model) (all 2026-10-13):

- **`AI.FORECAST` with TimesFM 2.5 (default):** no training step. Horizon up to 10,000 points, history up to 15,360
  points, minimum 3 points per series, `id_cols` for many series per query, prediction intervals (default 95%).
  Launch stage of 2.5 **not explicitly stated**; only 3.0 and multivariate are labelled Preview. Available in all BigQuery ML
  locations. Billed at BigQuery ML on-demand rates.
- **TimesFM 3.0 (Preview):** covariates (past and future), horizon 1,024, context 2,048. Moves to **token-based pricing
  from 1 Dec 2026**.
- **`ARIMA_PLUS` / `ARIMA_PLUS_XREG`:** you train them; explainable via `ML.EXPLAIN_FORECAST`, plus anomaly detection,
  `ML.DETECT_CHANGE_POINTS`.
- `AI.DETECT_ANOMALIES` and `AI.EVALUATE` exist for TimesFM.
- **Fit:** analysts. For the **DART 21418** demonstration this is the cheapest credible comparison: run persistence
  (yours) against ARIMA_PLUS against TimesFM on the same held-out split your handoff already defines, and report the
  interval coverage. Keep the forecast labelled *forecast*, never merged into observations, which your causal-policy
  triggers already enforce.

---

## 8. Fit by user group

| Function | Public | Analysts | Responders |
|---|---|---|---|
| 3.8 Flash structured extraction | indirect (reviewed output only) | **primary** | indirect |
| 3.5 Flash-Lite triage / dedupe | | **primary** | |
| 4 Argon | | occasional deep reading | |
| 3.8 Live voice | yes, server-mediated (age terms) | | **primary** (hands-free) |
| 3.5 Transcribe | | **primary** (voice evidence) | yes |
| Translation LLM / NMT | **primary** (hi/kn/ja views) | yes | yes |
| Document AI OCR | | when coordinates are needed | |
| Weather API alerts | **primary** (official, attributed) | yes | yes |
| Flood Forecasting API | yes (India/US) | **primary** | yes |
| Maps (geocode, routes) | yes | yes | **primary** |
| Maps grounding | skip (English-only) | | |
| Model Armor | protects all | protects all | protects all |
| Gemma 4 on-device | | | **primary** (offline) |
| BigQuery TimesFM / ARIMA | | **primary** | |

---

## 9. What is genuinely worth building

These are the parts nobody else at a hackathon will have, because they come from *your* evidence model, not from the APIs.

1. **"Shelf-life extractor": Gemini that extracts time, not facts.** One 3.8 Flash schema per source type that returns,
   for every claim: `entity`, `property`, `value`, **`observed_at` (with `time_basis`: stated / inferred / unknown)**,
   **`statement_kind` (observation / estimate / forecast / official instruction / unresolved / hearsay)**,
   **`attributed_to` ("residents say", "per CAL FIRE")**, and a **verbatim quote plus page or timestamp**. Server code
   rejects any claim whose quote isn't in the source, and never lets the model *set* receipt time. Most teams'
   extraction loses exactly the fields your schema exists for. This fills the "real text extraction" gap in the feature register.
2. **Official lifecycle as change triggers, not truth.** Poll Weather API alerts (US NWS/NTWC, Japan JMA) and Flood
   API gauges/status (India, US). Each new alert, update or expiry becomes a *trigger* on overlapping entities:
   "the shelter report predates JMA's tsunami warning for this polygon; reconfirm." This is the master-handoff road
   example built with real feeds. Expiry is never shown as all-clear, and India alerts are plainly shown as *not
   covered by this source* rather than silently missing.
3. **Copy detection across languages.** Use Gemini Embedding plus a Flash-Lite judge to group a Kannada WhatsApp
   forward, an English news line and a Hindi post that all trace back to one upstream report. They then collapse into a
   single origin in `independence counts`. Ten retweets stop looking like ten confirmations. This is cheap, visual, and
   speaks directly to "sources conflict".
4. **Voice evidence that keeps its language.** Transcribe or Live gives an original-language transcript (the evidence)
   plus a translation (derived and labelled), plus extracted claims with timestamps into the audio. Responders get
   Live with function calls into your read-only APIs ("what near me is older than 2 hours?"), never write access.
5. **Photo time-consistency check.** *You* read EXIF and upload time; Gemini describes the content and draws bounding
   boxes. The system flags conflicts such as a "taken" time older than the claimed event or no metadata. Present it as
   a question for review, never as a forgery verdict.
6. **"When does the picture stop being reliable?"** For DART 21418, compare persistence, ARIMA_PLUS and TimesFM, and
   show *interval width growing with horizon* next to observation age. It is an honest, visual answer to the
   problem statement's last clause.
7. **Model Armor plus your own Hindi/Kannada injection tests** in front of every model with tools. Google itself doesn't
   claim coverage for those languages. Saying so on stage is a strength.

## 10. What to skip

- **Search grounding as a truth source.** It imports web content of unknown age into the answer, the opposite of
  provenance. If used at all, store each result as a separate, dated, low-authority record.
- **Maps grounding** for the product. It's English-only and its attribution rules are strict. Use Geocoding, Places and
  Routes directly.
- **Document AI Custom Extractor / Classifier.** Generative extraction is "only English" and Kannada isn't supported.
  Gemini does this better for less.
- **Live Translate** as a core feature (Preview, audio-only, known voice/accent issues). Fine as a stretch demo.
- **A single trust score from Gemini.** Your own design rules it out; don't let a model reintroduce it.
- **Gemini 4 Argon in the hot path** (cost, and no Live). Keep it for analyst-triggered deep reads.
- **Fleet-wide on-device deployment, Chrome built-in AI, Firebase hybrid on web.** Device and browser constraints and
  unclear stages. Do one Gemma on-device demo at most.
- **Deep Research / agent models.** They are unverifiable multi-step outputs, the wrong shape for evidence.
- **Building on 2.0/2.5 Live IDs from the KSP repo.** Migrate to `gemini-3.8-live`.

## 11. Open items to verify before relying on them

1. Whether 3.8 Flash really serves from asia-south1 / asia-northeast1 (§1.1 conflict). Test with a real call.
2. Whether Vertex terms carry the Developer API's 18+ / "likely accessed by minors" restriction.
3. Flood API response fields and waitlist turnaround (needs approval).
4. Chirp 3's exact pricing SKU; Gemini Transcribe's file price.
5. Live API concurrent-session limits; Developer API RPM for your key (AI Studio).
6. Gemma 4 quality on Kannada voice; Gemini vs Document AI OCR on Kannada scans. No official benchmark found;
   run your own small labelled set.
7. Launch stages that pages leave unstated: Weather API, Maps Grounding Lite, Model Armor overall, TimesFM 2.5, ML Kit
   Translation.
