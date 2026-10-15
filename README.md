# SIGNAL — Disaster Information Trust System (MHash)

**SIGNAL** is an evidence-supported disaster information trust and decision-support system. It collects heterogeneous disaster reports (official bulletins, sensor observations, facility updates, citizen observations, and field reports), tracks timestamp provenance and delivery delay, detects conflicting claims, traverses asset dependencies, and schedules targeted verification tasks.

> [!IMPORTANT]
> **Data Integrity Notice:** Predictions and heuristic curves are strictly separated from verified physical observations. All model benchmarks evaluated against the hidden simulator world are labeled as synthetic; no claims of real-world validation (e.g. Harvey) are made without verified ground-truth labels.

---

## 🏛️ System Architecture

1. **Central Database (`db/`)**: PostgreSQL 16 + PostGIS 3.4. Schema-enforced immutability, temporal knowledge boundaries (`knowledge_basis`, `run_mode`), append-only audit trails, and strict separation between `core.records`, `analysis.claims`, and `ml.*` tables.
2. **Assessment & Trust Engine (`engine/`)**:
   - **Freshness & Delivery Delay**: Tracks receiver age, delivery delay, and publication age per asset/variable.
   - **Provenance & Origin Tracking**: Distinguishes independent verified origins from duplicated republishing.
   - **Conflict Classification**: Detects direct contradictions, possible state changes, numerical discrepancies, and supersessions.
   - **Dependency Graph**: Evaluates cascading dependencies (e.g., river rise $\to$ road accessibility $\to$ shelter access).
   - **Verification Tasks**: Prioritizes field inspections based on decision impact and information age.
3. **Objective 5: Baseline Reliability Models (`engine/reliability_models.py`, `engine/metrics.py`, `engine/evaluation.py`)**:
   - **Last-State Persistence**: Static persistence baseline ($P = 1.0$).
   - **Age-Based Persistence**: Exponential decay over total elapsed age $\tau$ ($2^{-\tau / t_{1/2}}$).
   - **Source + Age Model**: Modulates initial confidence by source reliability ($S(s)$) decaying toward an environmental floor.
   - **Two-State Markov Model**: Continuous-time two-state chain modeling transitions and state reversals (open $\leftrightarrow$ closed), converging to stationary ergodic probability.
   - **Evaluation Pipeline**: Evaluates Brier score, log loss, expected calibration error (ECE), sample counts ($N_{\text{labeled}}$, $N_{\text{missing}}$), and skill vs persistence across 15m, 30m, and 60m horizons. Missing labels are never treated as false.
4. **Synthetic World Simulator (`sim/`)**: Deterministic generator for flood, wildfire, and tsunami scenarios with continuous hidden ground-truth segments (`sim.truth`), delayed reports, source outages, and copy networks.
5. **Web Application & UI (`frontend/`, `app/`)**:
   - Modern React + TypeScript interface (`frontend/`) with role-based navigation (Public, Responder, Analyst).
   - Evidence drawer, timeline sawtooths, live/replay mode toggles, and verification task queue.

---

## 🚀 Quickstart & Setup

### 1. Prerequisites
- Python 3.9+
- Node.js 20+ and npm
- Docker and Docker Compose (for the PostgreSQL database)

### 2. Database Setup (Optional for standalone Python engine/frontend dev)
```bash
cp .env.example .env
# Set local FT_DB_PASSWORD in .env
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm fixtures
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev        # Starts Vite development server
npm run type-check # Runs TypeScript type checker
npm test           # Runs Vitest unit and integration suite (29 tests)
npm run build      # Generates production bundle
```

---

## 🧪 Running Engine & Reliability Models (Objective 5)

The baseline reliability models and evaluation pipeline run standalone without requiring an active database or network connection:

### Run Objective 5 Model Comparison Pipeline:
```bash
python3 run_reliability_baselines.py --entities 12 --horizons 900 1800 3600 --seed 42
```

**Options:**
- `--horizons [secs ...]`: Prediction horizons (e.g. `900 1800 3600` for 15, 30, and 60 minutes).
- `--entities [int]`: Number of simulated road/shelter assets (default: 12).
- `--seed [int]`: Reproducible random seed.
- `--unlabeled-rate [float]`: Fraction of injected unobserved outcomes (default: 0.08) to test missing-label handling.
- `--format [markdown|json|both]`: Output formatting.
- `--save-records [path.json]`: Exports DB-conformant rows for `ml.model_runs`, `ml.model_metrics`, and `ml.predictions`.

### Run Python Test Suites:
```bash
# Run all unit tests (models, engine, conflicts, freshness, graph, CSV ingestion)
python3 -m unittest discover tests

# Or run specific reliability model and evaluation tests:
python3 -m unittest tests/test_reliability_models.py tests/test_reliability_evaluation.py
```

### Run Simulation Tests:
```bash
node --test sim/sim.test.js
```

---

## 📋 Project Documentation Directory

| Document | Description |
|---|---|
| [docs/feature-register.md](docs/feature-register.md) | Feature register: implemented, tested, experimental, and designed capabilities |
| [docs/database/README.md](docs/database/README.md) | Central database design, schemas, and migration run commands |
| [docs/database/schema-reference.md](docs/database/schema-reference.md) | Relational schema reference (`core`, `analysis`, `ml`, `sim`, `raw`) |
| [docs/simulation.md](docs/simulation.md) | Synthetic world generator: hazards, sources, presets, and ground truth |
| [docs/application.md](docs/application.md) | Application routes, security boundaries, and API contracts |
| [docs/public-features.md](docs/public-features.md) | Public features (For You, Followed Incidents, Situation Overview) |
| [docs/gcp-setup.md](docs/gcp-setup.md) | Cloud service configuration and deployment options |
| [plan.md](plan.md) | Complete research design and 36-hour build guide |

---

## 🛡️ Repository & Event Guidelines

Please follow these guidelines throughout the Bug Bounty event:

### 1. Branch Rules
- Each team must maintain a single repository with three branches: `main`, `bugbounty`, and `fixing`.
- `main` is for ongoing development, `bugbounty` is for deployment and peer testing, and `fixing` is for bug fixes.
- Keep `main` and `bugbounty` in sync until the Attack Phase begins.
- **Never delete the `bugbounty` or `fixing` branches.**

### 2. Attack Phase (12:00 AM – 2:00 AM)
- The `bugbounty` branch will be frozen at the start of the Attack Phase. No changes or commits are allowed to this branch after the phase begins.
- Only the code on the `bugbounty` branch will be deployed for peer testing.
- Development may continue on `main`.
- Test only assigned projects and follow the event's testing guidelines.

### 3. Fixing Phase (2:00 AM – 3:30 AM)
- **Create the `fixing` branch directly from `bugbounty`** at the start of the Fixing Phase. Do not create it from `main` or any other branch.
- Commit all bug fixes to the `fixing` branch only.
- Keep `bugbounty` frozen throughout the Fixing Phase and subsequent evaluation.
- All fixing work must stop when the Fixing Phase ends at 3:30 AM.
- **Do not make any commits to the `fixing` branch after the Fixing Phase ends.** Post-deadline commits may result in disqualification from the Bug Bounty round.
- Merge validated fixes into `main` only after the Fixing Phase ends.
- Update `bugbounty` only after the organizers explicitly announce that evaluation is complete and development may resume.

### Important
- **You will be penalized for making any changes to another team's branches.**
- Follow the phase-wise instructions and do not modify restricted branches during the Bug Bounty round.

# Project documentation

The ingestion and exploration application is now in `app/`. See
[application setup and implementation boundaries](docs/application.md) for local startup, role-specific
flows, CSV imports, field drafts, API contracts and validation commands. After provisioning, run
`npm.cmd run web:build`, `npm.cmd start` and open [the local workspace](http://127.0.0.1:3000).

| Read | For |
|---|---|
| [docs/database/README.md](docs/database/README.md) | The central database: design, modules, run commands, enforced rules, what is not built |
| [docs/database/usage-guide.md](docs/database/usage-guide.md) | How we should use it: read/write patterns, roles, time, modelling workflow, scaling |
| [docs/database/source-reconciliation.md](docs/database/source-reconciliation.md) | Conflicts and gaps found across the handoff documents, and the decisions taken |
| [docs/database/schema-reference.md](docs/database/schema-reference.md) | Every table, column and query function (generated from the live database) |
| [docs/simulation.md](docs/simulation.md) | Synthetic world generator: wildfire (US), tsunami (Japan), flood (India) with hidden ground truth, six source types and density presets |
| [docs/public-features.md](docs/public-features.md) | The public features (share cards, changes, my places, routes, silence, message check, Ask/voice) and what they refuse to do |
| [docs/gcp-setup.md](docs/gcp-setup.md) | Connecting Google Cloud: Vertex AI, models, voice, routes, deployment (CLI commands) |
| [frontend/README.md](frontend/README.md) | The React frontend: run, layout, conventions |
| [docs/feature-register.md](docs/feature-register.md) | What exists, what is tested, what is only designed, and the checks actually run |
| [docs/handoff/](docs/handoff/) | Master handoff, predictive/schema review, kickoff prompt |
| [plan.md](plan.md) | Research design and 36-hour build guide (v2.1; schema names corrected) |
| [ai_agent_security.md](ai_agent_security.md), [adverserial_tests.md](adverserial_tests.md) | Security rules and test catalogue (database sections added) |

Start the database: `cp .env.example .env`, set a local password, then `docker compose up -d db` and
`docker compose run --rm migrate` (details in the database README). `.env` is ignored by git; never commit credentials.
### 4. Bug Reporting Rules
- Each team may report a maximum of **10 bugs overall**, with a maximum of **4 bugs per target team**.
- Bug reports must be clear and reproducible.
- Report critical vulnerabilities or exposed data privately to the organizers.

### 5. Important
- **Do not modify the `bugbounty` branch after the Attack Phase begins.** Unauthorized changes may result in disqualification from the Bug Bounty round.
- **Do not commit to the `fixing` branch after the Fixing Phase ends at 3:30 AM.** Violations may result in disqualification from the Bug Bounty round.
- Do not modify another team's branches or attempt to bypass repository restrictions.
- Test only assigned projects and authorized accounts. Destructive testing, denial-of-service attacks, phishing, malware deployment, and attempts to access unrelated systems are prohibited.

All teams are expected to follow these rules strictly throughout the event.
