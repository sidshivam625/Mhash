# Repository Guidelines

Please follow these guidelines throughout the Bug Bounty event.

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
