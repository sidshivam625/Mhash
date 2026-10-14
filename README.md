# FeelFree
# Repository Guidelines

Please follow these guidelines throughout the event.

### 1. Branch Rules
- The `bugbounty` and `fix` branches must **never be deleted**.
- The `bugbounty` branch will be deployed from the start of the event.
- Until the Bug Bounty round begins, keep `main` and `bugbounty` updated simultaneously and in sync.

### 2. Bug Bounty Phase — Attack
- Once the Bug Bounty round begins, **no further changes may be made to the `bugbounty` branch**.
- Hackathon development can continue on the `main` branch throughout this phase.

### 3. Fix Phase
- Once the attack phase ends, review the bugs reported during the Bug Bounty round.
- Implement the necessary fixes and push your changes to the `fix` branch.
- You will receive a heads-up before you are allowed to push your fixes for deployment.

### Important
- **You will be penalized for making any changes to another team's branches.**
- Follow the phase-wise instructions and do not modify restricted branches during the Bug Bounty round.

# Project documentation

| Read | For |
|---|---|
| [docs/database/README.md](docs/database/README.md) | The central database: design, modules, run commands, enforced rules, what is not built |
| [docs/database/usage-guide.md](docs/database/usage-guide.md) | How we should use it: read/write patterns, roles, time, modelling workflow, scaling |
| [docs/database/source-reconciliation.md](docs/database/source-reconciliation.md) | Conflicts and gaps found across the handoff documents, and the decisions taken |
| [docs/database/schema-reference.md](docs/database/schema-reference.md) | Every table, column and query function (generated from the live database) |
| [docs/feature-register.md](docs/feature-register.md) | What exists, what is tested, what is only designed, and the checks actually run |
| [docs/handoff/](docs/handoff/) | Master handoff, predictive/schema review, kickoff prompt |
| [plan.md](plan.md) | Research design and 36-hour build guide (v2.1; schema names corrected) |
| [ai_agent_security.md](ai_agent_security.md), [adverserial_tests.md](adverserial_tests.md) | Security rules and test catalogue (database sections added) |

Start the database: `cp .env.example .env`, set a local password, then `docker compose up -d db` and
`docker compose run --rm migrate` (details in the database README). `.env` is ignored by git; never commit credentials.
