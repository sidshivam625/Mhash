# SIGNAL — disaster information trust system

**Team FeelFree · Manipal Hackathon 2026**

**Members:** Shaunak, Siddhant, Priyali, Nayanatara, Ahsan

**Deployment:** reproducible local setup and container build available; hosted access details will be added when deployment is live.

SIGNAL helps people and response teams understand **what is known, how old it is, where reports disagree, and what needs checking** during a disaster. It ingests observations from different channels, preserves source and receipt history, and presents a shared evidence view to the public, analysts, and field responders. It does not declare places or routes “safe” from incomplete reports.

> **Scenario note:** The included flood, wildfire, and tsunami scenarios are simulated to let judges explore the full evidence workflow. SIGNAL is an evidence and decision-support system; it does not issue official emergency warnings or certify route safety. The proposed forecasting architecture in design files is future work.

## Contents

- [Problem and approach](#problem-and-approach)
- [Current capabilities](#current-capabilities)
- [Architecture and stack](#architecture-and-stack)
- [Run locally](#run-locally)
- [Judge walkthrough](#judge-walkthrough)
- [Configuration and deployment](#configuration-and-deployment)
- [Testing](#testing)
- [Data, AI, and credits](#data-ai-and-credits)
- [Limitations](#limitations)
- [Repository map](#repository-map)

## Problem and approach

Disaster updates come through bulletins, sensors, facility reports, news, and eyewitnesses. They can describe different places and times; some are delayed, revised, copied, or contradictory. A simple latest-report feed can hide those differences. SIGNAL keeps observations, publication/receipt times, review decisions, and source relationships visible. Its central question is **“What could a user have known at this time, from which evidence?”**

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

Other implemented components: deterministic flood, wildfire, and tsunami scenario generation with known ground truth; database functions for freshness and bounded graph traversal; a standalone Python shelter evidence/assessment toolkit; and **optional** Vertex embedding search. Ordinary word search works without that integration. See the [feature register](docs/feature-register.md), [application guide](docs/application.md), [staff assistant and graph](docs/assistant-graph.md), [public features](docs/public-features.md), and [evidence search](docs/evidence-search.md) for detailed boundaries.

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

## Run locally

### Prerequisites

- Windows PowerShell or a POSIX shell; **Node.js 22+**, npm, Docker Engine, and Docker Compose.
- **Python 3** for the standalone toolkit/importers; install `requirements-ingest.txt` only if using the Python PostgreSQL importers.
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
npm run web:install
npm run web:build
npm start
```

Open **http://127.0.0.1:3000** for development or a local judging run. `setup:local` provisions separate database service logins and writes them to the ignored `.env.app.local` file. It refuses to overwrite that file. Public browsing and public observations need no sign-in. For staff screens locally, add `AUTH_MODE=demo` to `.env` (role buttons, no sign-in, never on a public server) or set up Google sign-in ([docs/google-sign-in.md](docs/google-sign-in.md)). A fresh fixture install supplies a simulated road/shelter scenario and account actors. For the fuller evidence-search walkthrough, run `npm run evidence:demo` after setup.

Later starts need `docker compose up -d db` and `npm start`. Rebuild frontend changes with `npm run web:build`. For hot reload, run the API with `APP_ORIGIN=http://localhost:5173` and `npm run web:dev` in another terminal; Vite proxies `/api` to port 3000. See [frontend setup](frontend/README.md).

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

This walkthrough uses the simulated flood scenario. Use the hosted deployment when available, or the setup above:

1. Open the app and select the simulated flood incident. In **For you** or **Situation overview**, inspect current evidence, age, source, and unknown coverage.
2. Open a place card and its **evidence drawer**. Compare observation and receipt times; inspect provenance and review state.
3. Sign in as the generated **analyst**. In **Evidence explorer**, search `Road R12 bridge approach closed` after `npm run evidence:demo`. Find related reposts, then compare a later state change and a conflicting field report. Similarity finds candidates; the comparison uses explicit rules.
4. Use **Historical replay** to move the cutoff earlier. Later evidence and reviews disappear from that view.
5. In **Import desk**, preview a small CSV, inspect mapping and invalid rows, then commit. Preview does not publish claims; committed claims enter review.
6. Sign in as the generated **responder** to see assigned checks and submit an observation. An analyst can review it; self-review is prohibited.

The [judges’ presentation](docs/SIGNAL_judges_sdlc.pptx) summarizes this flow. The core walkthrough does not require a paid cloud service.

## Configuration and deployment

**Access:** The local setup above is available now. A hosted deployment is planned; its public URL and judging access details will be added here once verified. Compose provides database, migration, fixture, and test services; Node runs the app locally. The [Dockerfile](Dockerfile) builds the web/API container, while Compose currently has no `app` service. A hosted deployment needs persistent writable `APP_DATA_DIR`, separate DB role URLs, Google sign-in with a staff list ([docs/google-sign-in.md](docs/google-sign-in.md)), and HTTPS/secure cookies. See [application guide](docs/application.md) and [cloud setup](docs/gcp-setup.md).

The committed [.env.example](.env.example) is the full configuration reference:

| Variable | Purpose / local default |
|---|---|
| `FT_DB_PASSWORD`, `FT_DB_PORT`, `FT_DB_NAME`, `FT_DB_OWNER` | Local PostGIS credentials; port 55432 by default. Set a unique password. |
| `PORT`, `HOST`, `APP_ORIGIN`, `PUBLIC_BASE_URL` | HTTP bind, Vite origin, and share-link base; local app uses `127.0.0.1:3000`. |
| `APP_READ_DATABASE_URL`, `APP_INGEST_DATABASE_URL`, `APP_REVIEW_DATABASE_URL` | Separate service roles generated in `.env.app.local` by `setup:local`. |
| `APP_DATA_DIR` | Raw-file storage; generated locally. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_USERS`, `AUTH_DEFAULT_ROLE`, `AUTH_ALLOWED_DOMAINS` | Google staff sign-in and who gets which role ([docs/google-sign-in.md](docs/google-sign-in.md)). |
| `AUTH_MODE=demo` | Local development only: role buttons, no sign-in. Refused on an HTTPS deployment unless `ALLOW_DEMO_ON_PUBLIC=true`. |
| `AI_PROVIDER`, `AI_SEND_USER_CONTENT` | Defaults `local` and `false`: no external AI or user-content transmission. |
| `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GEMINI_API_KEY` | Only for selected external AI provider. |
| `LIVE_ENABLED`, `ROUTES_PROVIDER`, `GOOGLE_MAPS_API_KEY` | Optional voice and Google Routes; voice off and local plans by default. |
| `PUBLIC_LANGUAGES`, `DEFAULT_TIME_ZONE` | Offered languages and fallback time zone. |

Other model IDs, tuning, and limits are documented in `.env.example`. `.env` and `.env.app.local` are ignored by Git. Never commit credentials. For judging, generate staff test keys on the judging machine with `setup:local` or supply them privately; evaluators do not need administrative or infrastructure credentials.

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

Checks cover idempotent retries, review permissions, time cutoffs, import quarantine, database integrity, and simulator behavior. Earlier check records are in `docs/`, but pass counts depend on the current checkout and environment. On this Windows sandbox, the Python CSV tests could not write to `tempfile` directories, so that suite has not been verified here. Fixture tests do not establish emergency accuracy or performance at scale.

## Data, AI, and credits

### Data provenance

- **Simulated scenarios:** `db/fixtures/` and `sim/` produce simulated incidents, places, reports, and known ground truth. Records carry the database's `synthetic` data-mode label and are excluded from live-mode assessment.
- **Archives:** The repository also contains Harvey/ICS CSV or ZIP inputs and DART material. They are analysis/source inputs, not evidence of a live feed or model validation. Consult [ingestion mapping](docs/ingestion/), [database inventory](docs/database/README.md), and associated `*.audit.json` files. Upstream redistribution/license terms are not fully recorded for every archive; verify them before redistribution beyond this submission.
- **Model status:** DART dataset registration and feature/target definitions exist in SQL. No trained DART model artifact or production forecast endpoint is present. Standalone Python assessment/rolling tools are separate from the web app.

### AI disclosure

- **Development:** OpenAI Codex was used to inspect the repository, write this README, and generate the judges’ deck. The repo contains AI-assisted design/code material, but a complete historical list of development tools is not recorded; the team should add any other tools and purposes it used before final submission.
- **Runtime:** `AI_PROVIDER=local` uses deterministic local rules. Optional Google Gemini/Vertex AI can reword validated facts, process selected text/voice flows, or embed evidence when configured. Google Routes is a separate optional API. Generated text is guarded and can fall back to templates; voice and translated copy need human review before operational use. See [AI/security design](ai_agent_security.md) and [public feature notes](docs/public-features.md).

### Material dependencies

The app uses [React](https://react.dev/) (MIT), [Vite](https://vite.dev/) (MIT), [React Router](https://reactrouter.com/) (MIT), [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/) (check upstream notices), [PostgreSQL](https://www.postgresql.org/about/licence/) (PostgreSQL License), [PostGIS](https://postgis.net/) (check upstream notices), [`pg`](https://node-postgres.com/) (MIT), and [Lucide](https://lucide.dev/) (ISC). Optional [Google Gen AI SDK](https://github.com/googleapis/js-genai) is Apache-2.0; Google/Vertex AI and [Google Routes API](https://developers.google.com/maps/documentation/routes) are hosted services governed by their service terms. Node package licenses cited here are recorded in the lockfiles; exact versions and transitive dependencies are locked in `package-lock.json` and `frontend/package-lock.json`. There is no top-level project `LICENSE` file stating a license for the team’s original code.

## Limitations

- **Deployment and access:** the local setup is documented; the hosted endpoint will be listed after verification. Staff sessions currently use generated keys and in-memory state. Wider deployment needs organization sign-in, TLS, secure cookies, monitoring, and reviewed incident-level authorization.
- **Coverage:** fixtures and archives are not live operational feeds. There is no scheduled external collector or durable worker. CSV import is bounded and synchronous; arbitrary addresses are not geocoded.
- **Inference:** freshness is a policy threshold, not a calibrated probability. Numeric disagreement needs domain tolerances. No trained trust/forecast model, automated hazard propagation, or real-world calibrated accuracy claim is delivered by the app.
- **Search:** lexical search runs locally. Optional embedding search has only a small demo evaluation, can be slow/costly, and depends on quota. Similarity does not prove truth or independent origin.
- **Field use:** drafts work while the page remains loaded; there is no cold offline startup, background sync, attachment pipeline, or cross-device sync. Assigned checks are read-only in the app.
- **Safety:** routes describe evidence age and gaps, not certified traversability. Missing or stale reports are not an all-clear; emergency decisions require official guidance and on-the-ground verification.

Next milestones: registered external-source adapter and worker, stronger identity/deployment controls, richer field-task lifecycle, and separately evaluated model integration with held-out labels. The [feature register](docs/feature-register.md) distinguishes implementation from design.

## Repository map

| Path | Purpose |
|---|---|
| `app/` | Node API, validation, ingestion/review, public features, AI guard, provisioning, tests. |
| `frontend/` | React app, role-specific pages, shared evidence views, CSS, tests. |
| `db/` | PostGIS migrations, fixtures, SQL assertions, Docker scripts. |
| `sim/` | Simulated hazard scenarios, presets, known-truth scoring. |
| `engine/`, root Python modules, `ingest/` | Standalone trust/assessment algorithms and local adapters/importers. |
| `docs/` | Setup, database, feature, simulation, evidence, research, and handoff documentation. |
| `Dockerfile`, `docker-compose.yml`, `.env.example` | Container build, local database services, safe configuration template. |
| `plan.md`, `Architechture_Idea.png`, `pipeline_image.png` | Proposed research/model visuals, **not** deployed model diagrams. |

For branch, checkpoint, objectives, and Bug Bounty procedures, follow the **M# Round 2 Tech Rulebook** distributed by the organizers. Event instructions may be updated by the organizers.
