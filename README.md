# CrisisLens — disaster information trust system

**Team FeelFree · Manipal Hackathon 2026**

**Members:** Shaunak, Siddhant, Priyali, Nayanatara, Ahsan

**Hosted app:** [feelfree-signal.vercel.app](https://feelfree-signal.vercel.app) · **API:** [Cloud Run](https://feelfree-622363551250.asia-south1.run.app/api/features) · **Local delivery:** reproducible Docker/PostGIS setup below.

CrisisLens helps people and response teams understand **what is known, how old it is, where reports disagree, and what needs checking** during a disaster. It ingests observations from different channels, preserves source and receipt history, and presents a shared evidence view to the public, analysts, and field responders. The repository also contains a separately packaged, trained assessment model. The current web application does not call that model package; its evidence views and optional Gemini-assisted text features are separate. CrisisLens does not declare places or routes “safe” from incomplete reports.

> **Scenario note:** The included flood, wildfire, and tsunami scenarios are simulated to let judges explore the full evidence workflow. Model training artifacts are in this repository, but the packaged model has not been integrated into the hosted web/API path and its final held-out evaluation is incomplete. CrisisLens is an evidence and decision-support system; it does not issue official emergency warnings or certify route safety.

## Contents

- [Problem and approach](#problem-and-approach)
- [Current capabilities](#current-capabilities)
- [Architecture and stack](#architecture-and-stack)
- [Model pipeline and status](#model-pipeline-and-status)
- [Run locally](#run-locally)
- [Judge walkthrough](#judge-walkthrough)
- [Configuration and deployment](#configuration-and-deployment)
- [API and security](#api-and-security)
- [Testing](#testing)
- [Data, AI, and credits](#data-ai-and-credits)
- [Known limitations and future work](#known-limitations-and-future-work)
- [Repository map](#repository-map)

## Problem and approach

Disaster updates come through bulletins, sensors, facility reports, news, and eyewitnesses. They can describe different places and times; some are delayed, revised, copied, or contradictory. A simple latest-report feed can hide those differences. CrisisLens keeps observations, publication/receipt times, review decisions, and source relationships visible. Its central question is **“What could a user have known at this time, from which evidence?”**

```mermaid
flowchart LR
  A[Official and facility reports] --> I[Validate and ingest]
  B[Public and field observations] --> I
  C[Bounded CSV imports] --> I
  I --> R[(Raw objects and<br/>versioned records)]
  R --> T[Claims, provenance,<br/>review, time-aware reads]
  T --> P[Community view]
  T --> N[Analyst workspace]
  T --> F[Responder tasks and reports]
  T --> S[Evidence search and comparison]
  D[Simulated scenario generator] -. separate data mode .-> R
```

| Design principle | Implemented behavior |
|---|---|
| Separate time concepts | Observation, issue, receipt, and review times are stored separately. Late delivery does not refresh an old observation. |
| Preserve evidence | Raw checksums, versioned records, append-only review/audit history, and stable retry identifiers make changes traceable. |
| Show uncertainty | Freshness, missing coverage, silence, unreviewed claims, and same-scope disagreements remain visible. |
| Control hindsight | Historical reads use knowledge cutoffs; later arrivals and reviews do not appear in earlier replay views. |
| Separate scenarios | Database data/processing modes keep simulated evidence out of live assessments. |
| Ground AI output | Default local mode makes no external model calls; optional generated wording is checked against database facts. |

## Current capabilities

| Audience | Working flows |
|---|---|
| Community | Situation overview, reports by source, area status, followed incidents, changes, pinned places, silence, route evidence, message checking, share cards, and structured public observations. |
| Analyst | Evidence explorer with lexical search, related reports and deterministic comparison; review queue; historical replay; source health; bounded CSV preview/commit and quarantine. |
| Responder | Assigned field checks, structured observations, browser drafts, submission history, and shared evidence. |

Other implemented components: deterministic flood, wildfire, and tsunami scenario generation with known ground truth; database functions for freshness and bounded graph traversal; a standalone Python shelter evidence/assessment toolkit; and **optional** Vertex embedding search. Ordinary word search works without that integration. A separately packaged Python model includes trained heads and inference/service code; see [model pipeline and status](#model-pipeline-and-status) for its integration boundary. The [feature register](docs/feature-register.md), [application guide](docs/application.md), [public features](docs/public-features.md), and [evidence search](docs/evidence-search.md) describe the web application in more detail.

```mermaid
sequenceDiagram
  participant Source as Source / user
  participant API as Node API
  participant DB as PostGIS database
  participant Analyst as Analyst
  participant Viewer as Viewer
  Source->>API: Submit observation or preview CSV
  API->>DB: Validate, checksum, store record and claim
  API-->>Source: Result or row errors
  Analyst->>DB: Review claim (separate actor)
  Viewer->>API: Read now or authorized replay cutoff
  API->>DB: Query evidence known by cutoff
  DB-->>Viewer: Value, age, provenance, review state
```

## Architecture and stack

- **Frontend:** React 19, TypeScript, Vite, React Router, MapLibre GL, CSS. The Node server serves the production build from `frontend/dist`.
- **API:** Node.js 22+, native HTTP server, `pg`, WebSockets; role and incident checks on every protected request.
- **Database:** PostgreSQL 16 and PostGIS 3.4; forward-only SQL migrations, separate service roles, fixtures, disposable SQL tests. Core schemas are `raw`, `core`, `analysis`, `workspace`, `ml`, and `sim`.
- **Simulation/tooling:** Node.js scenario generator; Python 3 standard-library engine/CLI plus optional `psycopg` PostgreSQL importers.
- **Optional services:** Google Gemini/Vertex AI for selected text/voice/embedding features; Google Routes when configured. The core walkthrough runs without these services.

Raw bytes and immutable record references feed claims. Review history is separate from source text. Read-time functions apply the selected knowledge boundary, so a replay cannot see later evidence. Model definitions and predictions have separate `ml` tables; a prediction is not treated as a verified observation. [Database design](docs/database/README.md) explains the contracts and invariants.

## Model pipeline and status

The team-supplied [full pipeline diagram](docs/model-pipeline.png) describes a five-stage path: input capture; arrival-aware evidence; temporal and source analysis; calibrated outputs; and delayed evaluation. The compact view below shows the relationship between its main components.

```mermaid
flowchart LR
  A[Speech / audio, numeric streams, text reports] --> B[Capture raw input and receipt time]
  B --> C[Validate claims and maintain evidence ledger]
  C --> D[Build evidence available at decision time]
  D --> E[Numeric windows + categorical histories + source comparison]
  E --> F[Frozen Chronos-2 features + trained claim heads]
  F --> G[Calibrate forecasts and claim applicability]
  G --> H[Outputs with uncertainty, provenance and decision log]
  H -. later reference evidence .-> I[Delayed evaluation and versioned retraining]
```

<details>
<summary>Open the full model and evidence pipeline</summary>

![Detailed CrisisLens pipeline, from speech, numerical streams and text through evidence ledger, temporal analysis, calibration, outputs and delayed evaluation](docs/model-pipeline.png)

</details>

| Component | What is in this repository | Current boundary |
|---|---|---|
| Evidence platform | Node API, React interface, PostGIS ledger, role-scoped review, freshness and historical replay | Runs independently of the packaged Python model. |
| Model code and notebook | [Model_Final_ModelCode.zip](Model_Final_ModelCode.zip) and [Model_Final_Notebooks.zip](Model_Final_Notebooks.zip) contain the Python pipeline, FastAPI service code, and `FeelFree_FINAL_Train_Evaluate_Infer.ipynb`. [Model_Final.zip](Model_Final.zip) is the combined handoff. | The model service has its own `/v1/updates`, `/v1/snapshot`, and `/v1/decisions` contract; it is not connected to the Node app or the hosted API. |
| Trained checkpoint | [Model_Final_Checkpoints.zip](Model_Final_Checkpoints.zip) contains three trained head weights (`.safetensors`), a projection, relevance calibration, numeric interval calibration, and a manifest with hashes and model IDs. | The Chronos-2 backbone is frozen and identified by an exact revision, but its weight bytes are **not** in the archive; the model environment must download that revision. |
| Results | [Model_Final_Results.zip](Model_Final_Results.zip) contains training history, stage logs, and verification records. | Its `RESULTS_STATUS.json` says training and calibration completed, while final held-out evaluation, DART/Harvey transfer, and full episode API parity remain incomplete. Training loss must not be reported as field accuracy. |

The model pipeline uses arrival-aware evidence, numeric windows, categorical claim history, and source comparison. A frozen Chronos-2 backbone supplies numerical forecast features; a claim-conditioned encoder and trained heads estimate current applicability and continued validity. Calibration and explicit abstention are intended to keep uncertainty visible in the outputs. Later reference evidence is for evaluation, not an input to an earlier decision.

The packaged run explicitly **excluded audio** (`RUN_CONFIG.json`); the audio path in the diagram is an architectural branch, not an evaluated model input. The model bundle identifies `amazon/chronos-2` revision `29ec3766d36d6f73f0696f85560a422f50e8498c` as the frozen numerical backbone. The website continues to use its own database-backed rules and optional Gemini features until the model service is deployed and integrated. To inspect or reproduce the package, extract [Model_Final.zip](Model_Final.zip), read `04_final_results/RESULTS_STATUS.json`, and open `02_notebook/FeelFree_FINAL_Train_Evaluate_Infer.ipynb`. The bundled notebook instructions recommend Kaggle with a T4 GPU and internet access and default to reusing the fitted checkpoint (`RETRAIN_HEADS=False`); pinned Python dependencies are under `01_model_code/`. Model evaluation should use the archive's frozen protocol and report only completed held-out results.

## Run locally

### Prerequisites

- Windows PowerShell or a POSIX shell; **Node.js 22+**, npm, Docker Engine, and Docker Compose.
- **Python 3** for the standalone toolkit/importers. The packaged model has its own pinned dependencies and GPU guidance inside `Model_Final_ModelCode.zip`; it is not needed for the web quick start.
- Ports **3000** (app) and **55432** (database), or adjust `PORT` and `FT_DB_PORT`.
- Disk space for PostgreSQL, dependencies, and optional CSV archives. The ordinary demo does not require loading the large root-level archives.

### First run (PowerShell)

From the repository root:

```powershell
Copy-Item .env.example .env
# Edit .env: replace FT_DB_PASSWORD=change-me-locally with a unique local password.
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm fixtures
npm ci
npm run setup:local
npm --prefix frontend ci
npm run web:build
npm start
```

Open **http://127.0.0.1:3000** for development or a local judging run. `setup:local` provisions separate database service logins and writes generated analyst/responder access keys to the ignored `.env.app.local` file. It refuses to overwrite that file. Public browsing and public observations need no sign-in. For staff screens, select **Staff sign-in** and enter the matching `APP_ACCOUNTS` token from your local `.env.app.local`. A fresh fixture install supplies a simulated road/shelter scenario and account actors. For the fuller evidence-search walkthrough, run `npm run evidence:demo` after setup.

Later starts need `docker compose up -d db` and `npm start`. Rebuild frontend changes with `npm run web:build`. For hot reload, run the API with `APP_ORIGIN=http://localhost:5173` and `npm run web:dev` in another terminal; Vite proxies `/api` to port 3000. See [frontend setup](frontend/README.md). The Dockerfile can also be checked with `docker build -t signal .`; Compose supplies the local database and tools, not an app service. The complete Cloud Run/Vercel procedure is in [docs/deploy.md](docs/deploy.md).

### Additional commands

```powershell
npm run sim -- --hazard flood --preset rich --seed 7 --dry-run
npm run sim -- --hazard flood --preset rich --seed 7
npm run evidence:evaluate
docker compose run --rm test
npm test
npm run web:test
npm run web:build
```

The simulator writes only without `--dry-run` and requires a migrated **dev** database. A hazard/preset/seed combination has a stable run key; use a new seed or tag for another copy. See [simulation guide](docs/simulation.md). `evidence:evaluate` uses a small labeled scenario fixture to check search and comparison behavior.

## Judge walkthrough

This walkthrough uses the simulated flood scenario. Start at the [hosted frontend](https://feelfree-signal.vercel.app), or use the local setup above. A fresh local fixture install is needed for the evidence-search examples; hosted data may differ.

1. Open the app and select the simulated flood incident. In **For you** or **Situation overview**, inspect current evidence, age, source, and unknown coverage.
2. Open a place card and its **evidence drawer**. Compare observation and receipt times; inspect provenance and review state.
3. Sign in as the generated **analyst**. In **Evidence explorer**, search `Road R12 bridge approach closed` after `npm run evidence:demo`. Find related reposts, then compare a later state change and a conflicting field report. Similarity finds candidates; the comparison uses explicit rules.
4. Use **Historical replay** to move the cutoff earlier. Later evidence and reviews disappear from that view.
5. In **Import desk**, preview a small CSV, inspect mapping and invalid rows, then commit. Preview does not publish claims; committed claims enter review.
6. Sign in as the generated **responder** to see assigned checks and submit an observation. An analyst can review it; self-review is prohibited.

The [Round 2 judges’ presentation](docs/CrisisLens_Round2_Judges.pptx) summarizes this flow. Public screens require no account. To test staff screens on the hosted app, judges need a scoped analyst/responder demonstration key supplied privately by the team; they do not need administrative or infrastructure credentials. Local setup generates its own keys. The core local walkthrough does not require a paid cloud service.

## Configuration and deployment

**Hosted delivery:** the frontend is at [https://feelfree-signal.vercel.app](https://feelfree-signal.vercel.app) and the Cloud Run API is at [https://feelfree-622363551250.asia-south1.run.app](https://feelfree-622363551250.asia-south1.run.app). Browsers use the frontend's `/api` proxy; the direct API address is for diagnosis. The supplied model ZIPs are separate artifacts and are not loaded by that Cloud Run service. The local setup above remains a reproducible delivery path if hosted services are unavailable.

Compose provides the database, migration, fixture, and test services; Node runs the app locally. The [Dockerfile](Dockerfile) builds the web/API container, while Compose currently has no `app` service. Cloud deployment needs separate database service roles, staff account setup, HTTPS/secure cookies, correct Vercel origin settings, and durable private upload storage before real use. The generated local access keys are for development and demonstration. See [deployment steps](docs/deploy.md), [application guide](docs/application.md), and [cloud setup](docs/gcp-setup.md).

The committed [.env.example](.env.example) is the full configuration reference:

| Variable | Purpose / local default |
|---|---|
| `FT_DB_PASSWORD`, `FT_DB_PORT`, `FT_DB_NAME`, `FT_DB_OWNER` | Local PostGIS credentials; port 55432 by default. Set a unique password. |
| `PORT`, `HOST`, `APP_ORIGIN`, `PUBLIC_BASE_URL`, `TRUST_PROXY` | HTTP bind, allowed browser origin, share-link base, and trusted proxy behavior. Local app uses `127.0.0.1:3000`. |
| `APP_READ_DATABASE_URL`, `APP_INGEST_DATABASE_URL`, `APP_REVIEW_DATABASE_URL` | Separate service roles generated in `.env.app.local` by `setup:local`, or provided as Cloud Run secrets. |
| `APP_ACCOUNTS`, `APP_DATA_DIR`, `APP_SECURE_COOKIES` | Staff access keys, raw-file storage location, and secure cookie setting. Keep credentials out of Git and logs. |
| `AI_PROVIDER`, `AI_SEND_USER_CONTENT`, `AI_MODEL_*` | Defaults to local rules and no external user-content transmission; model IDs tune optional Gemini features, not the packaged Chronos-2 checkpoint. |
| `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GEMINI_API_KEY` | Only for the selected external AI provider. Prefer the Cloud Run service account over a key file. |
| `LIVE_ENABLED`, `ROUTES_PROVIDER`, `GOOGLE_MAPS_API_KEY` | Optional voice and Google Routes; voice off and stored/local plans by default. |
| `PUBLIC_LANGUAGES`, `DEFAULT_TIME_ZONE`, `WEB_MAP_HOSTS` | Offered languages, fallback time zone, and map tile hosts allowed by CSP. |

Other model IDs, tuning, and limits are documented in `.env.example`. `.env` and `.env.app.local` are ignored by Git. Never commit credentials. For judging, generate staff test keys on the judging machine with `setup:local` or supply them privately; evaluators do not need administrative or infrastructure credentials.

## API and security

| Operation | Example endpoint | Access |
|---|---|---|
| Incident discovery | `GET /api/bootstrap` | Public incidents; restricted incidents only for assigned staff. |
| Evidence overview and history | `GET /api/incidents/:key/overview` | Current public/scoped read; `as_of` history requires an assigned analyst. |
| Submit an observation | `POST /api/incidents/:key/observations` | Public or scoped responder input, validated server-side. |
| Preview and commit CSV | `POST /api/incidents/:key/imports/preview`, then `/imports/:job/commit` | Scoped analyst; bounded file, rows, columns and fields. |
| Review a claim | `POST /api/incidents/:key/reviews` | Scoped reviewer; self-review is denied. |
| Public evidence tools | `/changes`, `/silence`, `/routes`, `/ask`, `/rumor-check` | Public incidents; outputs describe evidence and uncertainty. |

The API checks role and incident access on protected requests, rejects unexpected write fields, assigns receipt time on the server, and uses separate database credentials for read, ingest, and review. Raw uploads are checksummed and not served as public files; repeated identifiers with different content are rejected. Sessions use HttpOnly cookies, and state-changing requests require the configured origin. Login/write limits and sessions are currently process-local, so they are not a complete multi-instance abuse control. See [docs/application.md](docs/application.md) and [docs/deploy.md](docs/deploy.md) for request contracts and production boundaries.

## Testing

| Command | Checks |
|---|---|
| `npm test` | Node API, validation, public features, AI guard, simulation unit tests. |
| `npm run web:test` | React/TypeScript tests. |
| `npm run web:build` | Frontend type check and production build. |
| `npm run check` | JavaScript syntax. |
| `npm run test:integration` | HTTP and disposable PostGIS integration; requires Docker/local setup. |
| `docker compose run --rm test` | SQL assertions against a disposable database. |
| `python -m unittest discover -s tests` | Python engine/ingestion suites. |
| Root `test_pipeline.py`, `test_rolling.py`, `test_rolling_receipt_metadata.py`, `test_shelter_adapters.py` | Separate experimental Python suites; these need extra packages such as NumPy/PyTorch and the expected `shelter` package layout, which this checkout does not install automatically. |
| `Model_Final.zip` → `01_model_code/tools/verify_final_model.py` and `02_notebook/FeelFree_FINAL_Train_Evaluate_Infer.ipynb` | Packaged model verification and notebook workflow; extract the archive and install its pinned model dependencies in a separate Python environment. Its reported training/calibration results do not replace a complete held-out evaluation. |

Checks cover idempotent retries, review permissions, time cutoffs, import quarantine, database integrity, and simulator behavior. Earlier check records are in `docs/`, but pass counts depend on the current checkout and environment. The packaged model includes service and training verification logs in `Model_Final_Results.zip`; they are evidence for that separate package, not proof that the hosted Node API serves its predictions. Fixture tests do not establish emergency accuracy or performance at scale.

## Data, AI, and credits

### Data provenance

- **Simulated scenarios:** `db/fixtures/` and `sim/` produce simulated incidents, places, reports, and known ground truth. Records carry the database's `synthetic` data-mode label and are excluded from live-mode assessment.
- **Archives:** The repository also contains Harvey/ICS CSV or ZIP inputs and DART material. They are analysis/source inputs, not evidence of a live feed or model validation. Consult [ingestion mapping](docs/ingestion/), [database inventory](docs/database/README.md), and associated `*.audit.json` files. Upstream redistribution/license terms are not fully recorded for every archive; verify them before redistribution beyond this submission.
- **Model package:** the `Model_Final*.zip` archives contain source, a notebook, trained head checkpoints, manifests and partial evaluation logs. Their external DART/Harvey/reviewed-gold inputs are referenced by hashes in `EXTERNAL_DATA_REQUIREMENTS.json` but are not included in the handoff archive. The frozen Chronos-2 backbone weights are also omitted. Neither the packaged model service nor its forecasts are wired into the deployed Node API. The web database has separate DART target/feature definitions and standalone Python assessment tools.

### AI disclosure

- **Development:** OpenAI Codex was used to inspect the repository, write this README, and generate the judges’ deck. The repo contains AI-assisted design/code material, but a complete historical list of development tools is not recorded; the team should add any other tools and purposes it used before final submission.
- **Web runtime:** `AI_PROVIDER=local` uses deterministic local rules. Optional Google Gemini/Vertex AI can reword validated facts, process selected text/voice flows, or embed evidence when configured. Google Routes is a separate optional API. Generated text is guarded and can fall back to templates; voice and translated copy need human review before operational use. See [AI/security design](ai_agent_security.md) and [public feature notes](docs/public-features.md).
- **Packaged model:** its code includes Chronos-2 (`amazon/chronos-2`), PyTorch-trained claim heads, and optional hosted text extraction adapters. The packaged run excluded audio and used frozen Chronos weights; optional text providers can require network access, credentials, quota, and a suitable privacy basis. Exact direct dependencies are pinned in the model code ZIP. Verify the license and terms of external datasets and model weights before redistribution or deployment.

### Material dependencies

The app uses [React](https://react.dev/) (MIT), [Vite](https://vite.dev/) (MIT), [React Router](https://reactrouter.com/) (MIT), [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/) (check upstream notices), [PostgreSQL](https://www.postgresql.org/about/licence/) (PostgreSQL License), [PostGIS](https://postgis.net/) (check upstream notices), [`pg`](https://node-postgres.com/) (MIT), and [Lucide](https://lucide.dev/) (ISC). Optional [Google Gen AI SDK](https://github.com/googleapis/js-genai) is Apache-2.0; Google/Vertex AI and [Google Routes API](https://developers.google.com/maps/documentation/routes) are hosted services governed by their service terms. Node package licenses cited here are recorded in the lockfiles; exact versions and transitive dependencies are locked in `package-lock.json` and `frontend/package-lock.json`. There is no top-level project `LICENSE` file stating a license for the team’s original code.

## Known limitations and future work

| Known limitation | Future work |
|---|---|
| **Unreliable connectivity at disaster sites:** Responders may lose access to live updates. Browser drafts currently work only while the page stays open. | Add an offline capable app with saved incident snapshots, a durable submission queue, and sync after reconnection. |
| **Latency:** Network delays, data ingestion, and optional AI calls can slow updates or answers. | Measure end-to-end delay, process incoming data in background workers, and show the last successful update time. |
| **Sparse data sources:** Some locations may have few reports, delayed reports, or no independent confirmation. | Integrate vetted official and field sources; show coverage gaps and uncertainty clearly. |
| **Simulated scenarios:** The current demonstrations do not establish accuracy during real emergencies. | Pilot with authorized real data and evaluate results against reviewed incident records. |
| **Limited field workflow:** Assigned checks are read-only, and uploads and drafts are not yet durable across device or server restarts. | Add task completion, durable file storage, and cross-device synchronization. |
| **Scaling and access controls:** Sessions and rate limits currently rely on in-memory state. | Move them to shared infrastructure and introduce individual staff accounts with auditable access. |

Further technical boundaries: CSV import is synchronous and bounded; no scheduled external collector is running. Optional embedding search has a small demonstration evaluation and can depend on provider latency and quota. The packaged model has trained heads and fitted calibration, but its final held-out and transfer evaluations are incomplete, its audio branch was excluded, and its service is not integrated into the hosted web app. Routes describe evidence age and gaps, **not certified traversability**. Missing or stale reports are never an all-clear; emergency decisions require official guidance and field verification. The [feature register](docs/feature-register.md) distinguishes implemented features from designs, and [deployment notes](docs/deploy.md) describe operational limits.

## Repository map

| Path | Purpose |
|---|---|
| `app/` | Node API, validation, ingestion/review, public features, AI guard, provisioning, tests. |
| `frontend/` | React app, role-specific pages, shared evidence views, CSS, tests. |
| `db/` | PostGIS migrations, fixtures, SQL assertions, Docker scripts. |
| `sim/` | Simulated hazard scenarios, presets, known-truth scoring. |
| `Model_Final.zip`, `Model_Final_*.zip` | Combined and split model handoff: source, notebook, checkpoints and results. The archives are separate from the deployed Node service. |
| `engine/`, root Python modules, `ingest/` | Standalone trust/assessment algorithms and local adapters/importers. |
| `docs/` | Setup, database, feature, simulation, evidence, research, model-pipeline visual, and handoff documentation. |
| `Dockerfile`, `docker-compose.yml`, `.env.example` | Container build, local database services, safe configuration template. |
| `plan.md`, `Architechture_Idea.png`, `pipeline_image.png` | Proposed research/model visuals, **not** deployed model diagrams. |

For branch, checkpoint, objectives, and Bug Bounty procedures, follow the **M# Round 2 Tech Rulebook** distributed by the organizers. Event instructions may be updated by the organizers.
