# Connecting Google Cloud

Everything the app needs from Google is controlled from `.env` (one place, `app/config.js`). The app runs with **no
Google account at all** (`AI_PROVIDER=local`): features fall back to fixed rules and English. This guide switches the
pieces on, in order, and says how to check each one.

> **Status of these commands.** They were written from the product documentation and the repo's own research notes
> (`docs/research/google-services.md`). They have **not** been run against your project. Model names and regional
> availability change often, so verify the two flagged items (Live model region, Vertex terms) before relying on them.

Replace `PROJECT_ID` and `REGION` throughout (`us-central1` is the default in `.env.example`).

## 0. One-time: tools and project

```bash
gcloud auth login
gcloud config set project PROJECT_ID
gcloud config set run/region REGION
gcloud services enable aiplatform.googleapis.com
```

## 1. Gemini through Vertex AI (recommended)

Vertex uses Application Default Credentials, so no key ever sits in `.env`. Customer content on Vertex is covered by
your Google Cloud terms; the free Gemini Developer API tier is not (its inputs can be used to improve products), which
is why `AI_SEND_USER_CONTENT` stays `false` there.

**Local development**

```bash
gcloud auth application-default login
```

In `.env`:

```
AI_PROVIDER=vertex
GOOGLE_CLOUD_PROJECT=PROJECT_ID
GOOGLE_CLOUD_LOCATION=us-central1
```

**A service account for the deployed app**

```bash
gcloud iam service-accounts create feelfree-app --display-name="FeelFree app"
gcloud projects add-iam-policy-binding PROJECT_ID \
  --member="serviceAccount:feelfree-app@PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/aiplatform.user"
```

**Check it**

```bash
npm run ai:check          # text, structured output, translation
npm run ai:check -- --live  # also opens and closes a voice session
```

`ai:check` prints the configuration (never keys), then reports each call as `ok` or `FAIL` with the reason.

**Locations.** Text models were available on `GOOGLE_CLOUD_LOCATION=global` and the voice model on `us-central1` in the
project this was tested with, so voice has its own `GOOGLE_CLOUD_LOCATION_LIVE`. `ai:check` tells you which one is wrong.
`AI_THINKING_LEVEL=low` is about three times faster than `medium` for these short, fact-bound answers.

## 2. Choosing models (no code edits)

Models are tiers plus optional per-task overrides, all in `.env`:

| Variable | Used for |
|---|---|
| `AI_MODEL_MAIN` | explanations, briefings, Ask |
| `AI_MODEL_FAST` | message reading (extraction), translation |
| `AI_MODEL_DEEP` | reserved for heavier analysis |
| `AI_MODEL_LIVE` | voice |
| `AI_MODEL_EXPLAIN`, `_TRANSLATE`, `_EXTRACT`, `_ASK` | override one task without touching the tiers |

Run `npm run ai:check` after any change. Other knobs: `AI_THINKING_LEVEL`, `AI_DAILY_CALL_LIMIT`,
`AI_PER_IP_PER_MINUTE`, `AI_TIMEOUT_MS`, `AI_EXPLAIN_MODE=template` (turns model wording off but keeps everything else).

## 3. Letting the public's text, voice and screenshots reach a model

Off by default. Evidence-derived text (explanations, briefings) can use a model without this switch because it contains
no user input. These features **send what a person typed, said or uploaded** to the model, so each needs
`AI_SEND_USER_CONTENT=true`:

- Ask (typed questions), voice, reading a screenshot, reading a non-English forwarded message.

Before turning it on: confirm your Vertex terms cover public use (the research notes flag an 18+ clause as unverified),
and decide your retention position. Prompts and answers are never stored by the app; `workspace.ai_usage` holds counts
and model names only.

## 4. Voice (Gemini Live)

```
LIVE_ENABLED=true
AI_SEND_USER_CONTENT=true
AI_MODEL_LIVE=gemini-3.8-live
```

**Verify:** that this Live model is available in your `GOOGLE_CLOUD_LOCATION` (the research notes could not confirm the
Vertex Live region list). Limits: `LIVE_MAX_SECONDS`, `LIVE_IDLE_SECONDS`, `LIVE_MAX_PER_IP`, `LIVE_MAX_TOTAL`. The
browser connects to the app's own WebSocket (`/api/live`); it never talks to Google or holds a credential.

## 5. Gemini Developer API instead of Vertex (quick tests only)

```bash
gcloud services enable generativelanguage.googleapis.com
gcloud services api-keys create --display-name=feelfree-gemini \
  --api-target=service=generativelanguage.googleapis.com
```

```
AI_PROVIDER=gemini_api
GEMINI_API_KEY=...        # keep out of git; .env is ignored
```

Keep `AI_SEND_USER_CONTENT=false` on the unpaid tier.

## 6. Real driving routes (optional)

By default routes use the roads the database tracks (`ROUTES_PROVIDER=plans`, free, approximate). For a real route:

```bash
gcloud services enable routes.googleapis.com
gcloud services api-keys create --display-name=feelfree-routes \
  --api-target=service=routes.googleapis.com
```

```
ROUTES_PROVIDER=google
GOOGLE_MAPS_API_KEY=...
```

The key is used by the server only. The route is matched to tracked roads (`ROUTES_MATCH_METERS`) and not stored; the
screen states how much of the route those roads cover. A person's location is sent to Google only if the client passes
it; the stock UI does not.

To pre-compute the road lists for the plans provider:

```bash
npm run routes:plan -- --incident INCIDENT_KEY     # or --all
```

## 7. Deploying (Cloud Run + Cloud SQL)

The app needs PostgreSQL with PostGIS. Cloud SQL supports it.

```bash
gcloud services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com secretmanager.googleapis.com

# database
gcloud sql instances create feelfree-db --database-version=POSTGRES_16 --region=REGION \
  --tier=db-custom-2-7680 --root-password="$(openssl rand -hex 24)"
gcloud sql databases create fftrust --instance=feelfree-db
```

Run the migrations once, from a machine that can reach the instance (Cloud SQL Auth Proxy shown):

```bash
cloud-sql-proxy PROJECT_ID:REGION:feelfree-db --port 5433 &
export PGHOST=127.0.0.1 PGPORT=5433 PGUSER=postgres PGDATABASE=fftrust PGPASSWORD=...
MIGRATIONS_DIR=db/migrations bash db/scripts/migrate.sh
```

Migration 0001 creates the PostGIS extension itself (the connecting user must be allowed to; on Cloud SQL the default
`postgres` user is). Then create the three **service logins** the
app uses (the app refuses owner or superuser connections), exactly as `npm run setup:local` does for a dev database:

```sql
CREATE ROLE svc_read   LOGIN PASSWORD '...' IN ROLE ft_analyst;
CREATE ROLE svc_ingest LOGIN PASSWORD '...' IN ROLE ft_collector;
CREATE ROLE svc_review LOGIN PASSWORD '...' IN ROLE ft_api;
```

Store the secrets, then deploy from source (uses the repo `Dockerfile`):

```bash
printf '%s' 'postgresql://svc_read:...@/fftrust?host=/cloudsql/PROJECT_ID:REGION:feelfree-db' | gcloud secrets create app-read-url --data-file=-
# repeat for app-ingest-url and app-review-url, and app-accounts (the APP_ACCOUNTS JSON for analysts/responders)

gcloud run deploy feelfree --source . --service-account=feelfree-app@PROJECT_ID.iam.gserviceaccount.com \
  --add-cloudsql-instances=PROJECT_ID:REGION:feelfree-db \
  --set-secrets=APP_READ_DATABASE_URL=app-read-url:latest,APP_INGEST_DATABASE_URL=app-ingest-url:latest,APP_REVIEW_DATABASE_URL=app-review-url:latest,APP_ACCOUNTS=app-accounts:latest \
  --set-env-vars=AI_PROVIDER=vertex,GOOGLE_CLOUD_PROJECT=PROJECT_ID,GOOGLE_CLOUD_LOCATION=us-central1,APP_SECURE_COOKIES=true,DEFAULT_TIME_ZONE=Asia/Kolkata \
  --min-instances=1 --max-instances=1 --allow-unauthenticated
```

Also grant the service account `roles/cloudsql.client` and `roles/secretmanager.secretAccessor`. After the first deploy,
set `PUBLIC_BASE_URL` (and `APP_ORIGIN`) to the service URL so card QR codes and same-origin checks use it, then redeploy.

**Known limits of this deployment shape (why `max-instances=1`):**

- Sessions and rate limits are held in memory, so a second instance would not see the first's sign-ins.
- Imported CSV bytes are stored on local disk (`APP_DATA_DIR`); Cloud Run disk is ephemeral. Mount a Cloud Storage
  volume (`--add-volume` / `--add-volume-mount`) and point `APP_DATA_DIR` at it before relying on imports.
- Nothing here has been load tested; uncached evidence snapshots take a few seconds on large simulated incidents.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `ai:check` says `AI_PROVIDER=vertex needs GOOGLE_CLOUD_PROJECT` | project not set in `.env` |
| `FAIL ... 403` / permission denied | `gcloud auth application-default login` not done, or the service account lacks `roles/aiplatform.user` |
| `FAIL ... 404` / model not found | the model id is wrong or not offered in `GOOGLE_CLOUD_LOCATION`; change the `AI_MODEL_*` variable |
| `FAIL ... 429` | quota; lower `AI_PER_IP_PER_MINUTE` or request more quota |
| Voice button missing in the UI | needs `LIVE_ENABLED=true` **and** `AI_SEND_USER_CONTENT=true` **and** a non-local provider |
| Cards show a wrong link | set `PUBLIC_BASE_URL` |
