# SIGNAL software development lifecycle

**Team FeelFree · Manipal Hackathon 2026**

SIGNAL follows a **stage-gated, iterative waterfall** lifecycle. Each phase produces an inspectable artifact and has an exit check before a release advances. Implementation feedback can return to requirements or design; the arrows below describe the delivery order, not a ban on iteration. This model covers the evidence platform, web application, simulated scenarios, optional AI integrations, research tooling, deployment, and continued operation.

## Lifecycle at a glance

```mermaid
flowchart LR
  A[1. Discover<br/>problem, users, data] --> B[2. Specify<br/>requirements, acceptance]
  B --> C[3. Design<br/>architecture, schema, trust rules]
  C --> D[4. Build<br/>API, UI, ingestion, simulation]
  D --> E[5. Integrate<br/>end-to-end workflows]
  E --> F[6. Verify<br/>tests, security, usability]
  F --> G[7. Release<br/>deploy, access, handoff]
  G --> H[8. Operate<br/>monitor, review, improve]
  F -. defects and evidence .-> C
  H -. user and incident feedback .-> B
```

**Status as of 15 October 2026:** discovery, requirements, and architecture have documented baselines; the core API, database, frontend, and simulator have implementations; integration and verification continue; hosted access and operational monitoring remain release work. The statuses describe repository evidence, not a claim that every designed feature is complete.

## Phase gates and project artifacts

| Phase | SIGNAL work and tangible output | Exit check | Current position |
|---|---|---|---|
| **1. Discover** | Define the disaster-information problem, audiences (community, analyst, responder), existing source types, time/provenance risks, and scenario boundaries. Inputs: [plan](../plan.md), [product context](../frontend/docs/PRODUCT_CONTEXT.md), [research](research/). | Team can explain the user decision the system supports and the sources it can actually use. | Baseline documented. |
| **2. Specify** | Turn needs into functional and nonfunctional requirements: observation intake, review, freshness, conflict, replay, role permissions, accessibility, reproducible setup, and data-mode separation. Inputs: [acceptance criteria](../frontend/docs/MVP_ACCEPTANCE_CRITERIA.md), [role matrix](../frontend/docs/ROLE_MATRIX.md), [feature register](feature-register.md). | Every release-critical capability has an owner, acceptance test, and an explicit `implemented` / `planned` status. | Baseline documented; maintain as scope changes. |
| **3. Design** | Define React–Node–PostGIS boundaries, immutable record and claim contracts, knowledge-time rules, actor roles, API schemas, incident/scenario modes, and optional AI guardrails. Inputs: [database design](database/README.md), [schema](database/schema-reference.md), [application contract](application.md), [AI security](../ai_agent_security.md). | Design review confirms time semantics, provenance, access control, and failure behavior before adding a data source or model. | Core design implemented; some extensions remain designed only. |
| **4. Build** | Implement SQL migrations and fixtures; Node API, CSV preview/commit, review and search; React role views; scenario generator; standalone Python adapters; tests alongside each component. | Code builds, database migrates cleanly, and changed behavior has focused automated checks. | Core implementation exists. |
| **5. Integrate** | Exercise complete paths: source → immutable record → claim → review → current/replay view; public/analyst/responder flows; scenario loading; optional provider failure and local fallback. | A fresh checkout can reproduce a full scenario without private team intervention. Staff permissions, retries, and error states work across the UI, API, and database. | Partly complete; external feed worker and full task closure are future increments. |
| **6. Verify** | Run Node, frontend, Python, SQL, and disposable HTTP/database checks; inspect browser flows, accessibility, performance, data provenance, dependency/security findings, and scenario scoring. | Release checks pass on the candidate commit; open risks are recorded and user-facing claims match measured evidence. | Automated suites exist; full deployment, browser, load, and operational checks remain. |
| **7. Release** | Build the frontend/API container, migrate a persistent database, configure secrets and role-specific DB URLs, set secure origin/cookies, publish access details, and perform a fresh-environment smoke test. | Judges can access the selected delivery method independently; rollback and data-backup procedures are known. | Local setup documented; hosted deployment in progress. |
| **8. Operate and improve** | Track availability, source freshness, failed imports, review backlog, latency, user reports, and accessibility defects. Feed lessons into requirements; release small verified increments. | Incidents and defects have owners, evidence, resolution, and regression checks. | Planned for hosted operation. |

## Workstreams through the lifecycle

| Workstream | Design and build evidence | Release-critical checks |
|---|---|---|
| **Evidence and database** | `db/migrations/`, `db/fixtures/`, `db/tests/`, [database guide](database/README.md) | Append-only/version checks, receipt time, mode separation, replay cutoff, privileges, migration repeatability. |
| **Intake and trust API** | `app/service.js`, `app/validation.js`, `app/features/`, `ingest/`, [app guide](application.md) | Invalid input quarantine, stable retry keys, review separation, source attribution, same-origin and incident scope. |
| **User experience** | `frontend/src/features/`, `frontend/src/app/`, [frontend guide](../frontend/README.md) | Community/analyst/responder journeys, empty/error states, mobile and keyboard access, evidence explanation. |
| **Scenarios and evaluation** | `sim/`, [simulation guide](simulation.md), [evidence-search evaluation](evidence-search.md) | Determinism, scenario labeling, hidden truth isolation, realistic failure modes, no real-world accuracy inference from scenario-only checks. |
| **Optional AI and external services** | `app/ai/`, `app/features/ask.js`, `app/features/live.js`, `app/scripts/index-evidence.js`, [cloud guide](gcp-setup.md) | Local fallback, bounded costs/rates, fact grounding, privacy setting, quota failures, source and model attribution. |
| **Deployment and operations** | `Dockerfile`, `docker-compose.yml`, `.env.example`, `app/scripts/setup-local.js` | Environment-specific secrets, database migration/backup, health and smoke checks, secure public access, monitoring. |

## Release verification sequence

The exact commands are in the [README](../README.md). Run them on the candidate commit and record the result rather than carrying forward an old pass count:

1. **Static and unit checks:** `npm run check`, `npm test`, `npm run web:test`, `npm run web:build`, and the supported Python tests.
2. **Database checks:** `docker compose run --rm test`; apply migrations to a clean database and repeat migration to verify a no-op.
3. **Integration checks:** `npm run test:integration`; verify public and scoped staff access, imports, review decisions, retries, and historical cutoff behavior.
4. **Browser walkthrough:** run the simulated flood journey: situation → evidence → related reports → replay → import/review → responder observation. Check keyboard focus, loading/error states, and narrow screens.
5. **Deployment smoke test:** open the actual delivery endpoint from another device/account; verify API and database reachability, a generated staff test account, one read and one controlled write, server logs, and recovery instructions.

## Change and release control

- Record each requested capability in the feature register with a concrete acceptance example. Distinguish **working**, **experiment**, and **planned** in the UI and presentation.
- Update the API/schema contract before changing stored evidence or time semantics. SQL migrations are forward-only; preserve old records and audit history.
- Treat real source connectors and ML models as separate increments. For a source: document owner, usage rights, cadence, receipt-time policy, error/quarantine behavior, and a test dataset. For a model: establish labels, held-out evaluation, calibration, failure cases, artifact, and rollback before making performance claims.
- For each release, save the commit identifier, test results, migrations, configuration changes, deployment URL/access instructions, known limitations, and rollback plan. Follow the organizer’s branch and submission rules for the event.

This lifecycle is a **project management model**. It does not imply that planned external feeds, model training, production identity, or hosted monitoring already exist.
