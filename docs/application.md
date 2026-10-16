# Ingestion and exploration workspace

This increment adds a local Node.js application to the existing PostgreSQL/PostGIS database. It does
not implement or replace the team's encoder/fusion/temporal/model-head architecture.

## What the repository inspection found

Before this increment the repository had twelve database migrations, synthetic road/shelter fixtures,
dataset inventories, SQL tests and design/security documents. It had no application manifest, frontend,
HTTP API, collector, import parser, service login provisioning or trained model. The database's
`analysis.latest_observation` also consulted current review state during historical replay. Migration
0091 adds cutoff-aware review lookup and updates that function without editing an applied migration.

## Run locally

Requires Node.js 22+ and the existing Docker/PostGIS service. Keep all services on loopback.

```powershell
# First initialize .env from .env.example and set your own local DB password, if not already done.
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm fixtures
npm.cmd ci
npm.cmd run setup:local
npm.cmd run web:install
npm.cmd run web:build
npm.cmd start
```

Open http://127.0.0.1:3000. Public browsing and public observations do not require sign-in. Staff screens need either
Google sign-in ([google-sign-in.md](google-sign-in.md)) or, for local development only, `AUTH_MODE=demo` in `.env`, which shows
"Demo roles" buttons instead of a sign-in (anyone who can reach the server can then act as staff, so never use it on a public site).
The setup command refuses to overwrite an existing credential file or rotate existing service logins.
Subsequent starts only need `npm.cmd start` (and a running database). The screens are the React app in
`frontend/` (see `frontend/README.md`); the Node server serves its build from `frontend/dist`. For development with hot
reload run `npm.cmd run web:dev` with `APP_ORIGIN=http://localhost:5173`. The public features (changes, cards, routes,
silence, message checking, Ask, voice) are described in `docs/public-features.md`, and connecting Google Cloud in
`docs/gcp-setup.md`.

`setup:local` uses the database owner solely to create three dedicated service logins in the dev
profile. The application uses `ft_analyst` for reads, `ft_collector` for ingestion and `ft_api` for reviews.
It refuses owner/superuser application connections. Setup does not create a production identity system.

## User flows

| User | Initial experience | Ingestion | Exploration |
|---|---|---|---|
| Public | "For you": what changed since the last visit, pinned places, silence, routes, message checker, Ask | Structured observation, explicit place/property/scope/time, confirmation before submission | Place search, property cards, evidence drawer and delivery timeline at current server time |
| Analyst | Authenticated workspace scoped to configured incidents (analysis, evidence, review, replay, sources, imports) | Bounded CSV upload/paste, semantic column mapping, row preview, explicit commit, quarantine | Review queue, source collection health, provenance and replay |
| Responder | Authenticated field screens (tasks, submit observation, submissions, shared evidence; not the analyst-only screens) | Structured field observations or device drafts with stable retry identifiers | Own assigned checks, shared evidence, explicit sync outcomes |

Every workspace initially uses current database server time. Incidents are discovered from the database,
with live incidents ordered first; no incident identifier or scenario timestamp is embedded in the UI.
Historical reads require an assigned analyst identity and live in the evidence explorer, using a native
date/time picker bounded by the incident's earliest known evidence and database server time.
Public and responder historical API requests are denied. Submissions never backdate receipt to the
analyst's selected historical cutoff. Real archived incidents are read-only in this
workspace; their historical-availability requirements are not silently replaced with observation time.

The schematic map plots existing PostGIS point/line/polygon coordinates. The fixture coordinates are fictional.
It has no street basemap, geocoding, route planning or inferred safety. Place search searches registered
assets rather than pretending to geocode arbitrary addresses.

## Request and database flow

1. Validate the session, action and incident scope. Public input cannot choose source identity, data
   mode, receipt time, provenance independence, review state or assessment values.
2. Validate the selected entity/property, categorical vocabulary, finite numeric ranges, canonical unit
   and timestamp. Unknown time remains NULL. Future observations are rejected (quarantined in CSV).
3. Preserve original JSON/CSV bytes under a SHA-256 filename outside PostgreSQL. `raw.objects` holds an
   immutable checksum/reference. The server never serves these files or accepts arbitrary storage paths.
4. In one transaction insert the versioned record, claim and numeric measurement where applicable.
   Log collection outcomes. Stable client/source identifiers plus transaction advisory locks handle
   retries and concurrency. Reusing an identifier with different content returns 409; corrections need
   a new identifier. Automatic correction/supersession linking is a later adapter feature.
5. CSV previews persist a `workspace.import_jobs` row tied to incident, actor and immutable raw object.
   Commit locks that job, verifies stored bytes, revalidates rows, writes valid observations and records
   invalid-row reasons in `raw.quarantine`. A conflicting identifier rolls back the entire commit.
6. Exploration reads through knowledge-cutoff functions; age comes from `analysis.latest_observation`
   in SQL. A reviewed claim becomes usable only after its review's actual server timestamp. A reviewer
   cannot review their own submission/import. Review decisions and audit entries are append-only.

`workspace.incident_channels` is the server-side mapping from incident and submission channel to dataset.
Datasets must require review and match the incident's data mode. The dev fixture supplies mappings for
the fictional incident only; other incidents cannot accept writes until explicitly configured.

## API

All writes require same-origin JSON requests. Sessions use HttpOnly, SameSite=Strict cookies and expire
after eight hours. Staff sign in with a Google account (OpenID Connect, done on the server; see [google-sign-in.md](google-sign-in.md)) and the
server decides the role from the verified e-mail address. Sessions are in memory, with bounded per-address login/write rates.
It binds to 127.0.0.1; deployment needs TLS/secure cookies, a reviewed reverse-proxy configuration and stronger operational controls.

| Method | Path | Permission |
|---|---|---|
| GET | `/api/bootstrap` | Public incidents plus explicitly permitted restricted incidents |
| GET | `/api/auth/google/start`, `/api/auth/google/callback` | Google sign-in; the role comes from the server's staff list, never from the request |
| POST | `/api/session` | Demo roles only (`AUTH_MODE=demo`, local development); refused otherwise |
| POST | `/api/logout` | Same-origin caller |
| GET | `/api/incidents/:key/overview` | Public or explicitly scoped incident read at server time |
| GET | `/api/incidents/:key/overview?as_of=ISO` | Assigned analyst historical read only |
| POST | `/api/incidents/:key/observations` | Public channel or scoped responder identity |
| GET/POST | `/api/incidents/:key/{public,changes,silence,routes,cards,explain,brief,rumor-check,ask}`, `/api/cards/:code`, `/api/features` | Public incidents only; see `docs/public-features.md` |
| WS | `/api/live?incident=&lang=` | Voice (off unless `LIVE_ENABLED`); same-origin only; capped per address |
| POST | `/api/incidents/:key/imports/preview` | Scoped analyst |
| POST | `/api/incidents/:key/imports/:job/commit` | Scoped analyst who owns the job |
| POST | `/api/incidents/:key/reviews` | Scoped analyst/reviewer; no self review |
| GET | `/api/incidents/:key/sources` | Scoped analyst |
| GET | `/api/incidents/:key/checks` | Scoped responder; own assigned tasks only |

Observation fields: `client_id`, `entity_key`, `variable_key`, `value`, `observed_at` (timezone-qualified
ISO or null), optional `scope_key`, `note`, `unit_key`. All other fields are rejected. Supported property
and entity combinations come from `analysis.inventory_members` and `analysis.coverage_inventories`,
joined to the selected incident and its registered entities. Only `causal_ok` variables are accepted as
observations. Labels, permitted values, canonical units and numeric ranges come from `ref.variables`
and `ref.units`. The frontend and backend use the same DB mapping; there is no separate property list.
Add or remove an inventory membership to enable or disable a place/property pair. Collection channels
must also be explicitly configured. Missing configuration disables submission; it creates no fallback data.
The import desk displays actual configured identifiers and a header contract, with no fabricated CSV rows.

CSV required canonical columns: `record_key,entity_key,variable_key,value,observed_at`. Optional columns:
`scope_key,unit_key`. Explicit mapping can translate other column names. Maximum 256 KiB, 500 data rows,
64 columns, 8,000 characters per field; HTTP requests are capped at 300 KiB. A preview does not publish
claims. Committed imports enter independent review rather than acquiring official source authority.

## Assessment and display limits

- Freshness thresholds are existing database rows with visible policy basis, not calibrated probabilities.
- Different categorical values are compared only for the same entity, property, scope and unit. Overlapping
  observation intervals produce a disagreement flag; different observation times produce a possible-state-
  change flag. Unreviewed involvement is shown. Numeric disagreements are not inferred without tolerances.
- Current assessments are derived on read, not persisted model assessments. Model status is `not_connected`.
  Forecasts, learned source weights, graph-driven hazard propagation and automated decisions are absent.
- Source expiry is shown without treating it as an all-clear. Full bulletin correction/cancellation processing
  is not implemented; this increment accepts structured observations, not official-instruction ingestion.
- Reads are bounded to 1,000 claims, 100 property groups and 500 entity/inventory rows; truncation is visible.
  Inventory counts describe configured tracked properties, not all roads/shelters in the real world.
- Current views refresh every minute while open ("For you" also refreshes at the moment an item is due to go out of date). Replay is fixed to its selected cutoff. There is no server
  scheduler, durable background worker or push/notification service yet. CSV processing is synchronous and
  bounded, with persisted preview/commit state; it is not presented as an asynchronous collector platform.
- Device drafts use browser local storage under the signed-in user's name and incident. They can contain
  notes, so use a trusted device. Offline capture works while the page remains loaded; there is no service
  worker for cold offline startup, attachment upload, background sync or cross-device synchronization.
- The overview response carries the incident's `time_zone`; every time on screen is shown in it.
- Assigned checks are read-only in the app. A field observation does not auto-resolve a verification task.
- DB grants remain the second boundary; incident visibility is enforced by the API, not database RLS.

## Checks

```powershell
npm.cmd test                 # parser, HTTP boundary, static serving, AI layer, public-feature logic, voice bridge
npm.cmd run web:test         # frontend unit tests (Vitest)
npm.cmd run web:build        # frontend type-check and build
npm.cmd run check            # JavaScript syntax
npm.cmd run test:integration # actual HTTP + disposable PostGIS database, all migrations and fixtures
docker compose run --rm test # existing SQL assertion suites, separate disposable database
npm.cmd audit               # dependency advisory check
```

The integration script creates only `ft_web_test_<random hex>` databases and unique test login roles,
runs real ingestion/review/import requests, and removes them in `finally`. It does not alter working
evidence. Docker access and permission to create disposable databases/roles are required.

Implemented integration cases cover public/private incident reads, forged trusted fields, future times,
per-property age, possible changes, unknown time, concurrent retries, altered identifier reuse, import
preview/quarantine/reimport/job ownership, transaction rollback, review permissions, self review, historical
review isolation, analyst-only history, DB-defined property changes, empty incidents and assigned-check permissions. Browser smoke checks should also cover literal hostile
markup in the evidence drawer, public confirmation, analyst preview/commit, and responder device drafts.

Next independent increments: a registered source adapter and worker, attachment processing and uncertain
entity matching, organizational sign-in, broader location discovery/basemaps, complete verification task
actions, and the separately owned model integration contract. None requires rebuilding the core database.
