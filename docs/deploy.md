# Deploying SIGNAL from the current release branch

Backend (API + database) on Google Cloud: **Cloud Run + Cloud SQL**. Frontend on **Vercel**. Deploy the same reviewed commit to both services. Run the security release checks below before deployment.

```
Browser -> Vercel (static React app, rewrites /api/* to Cloud Run) -> Cloud Run (Node server) -> Cloud SQL (Postgres + PostGIS)
                                                                                         \-> Vertex AI (Gemini) with the service account, no key file
```

The browser calls `/api` on the Vercel address. Vercel rewrites those requests to Cloud Run, so session cookies remain on the browser's site. Direct Cloud Run requests are still possible while its public URL is enabled; the Origin header is a browser CSRF control, not an authentication boundary.

Commands are PowerShell. Replace nothing unless it says so. Nothing here was run against a real project when it was written: read the output of each step before starting the next one.

## 0. One-time setup on your machine

```powershell
gcloud auth login
gcloud auth application-default login
gcloud config set project feelfree-511622
docker version
```

Variables used by every later step (re-run these in each new PowerShell window):

```powershell
$PROJECT = "feelfree-511622"
$REGION  = "asia-south1"
$INSTANCE = "feelfree-db"
$SERVICE = "feelfree"
$SA = "feelfree-app@$PROJECT.iam.gserviceaccount.com"
$CONN = "${PROJECT}:${REGION}:${INSTANCE}"
```

Billing must be enabled on the project. Cloud SQL costs money while it exists; delete it when the event is over (section 10).

## 1. Turn on the Google APIs

```powershell
gcloud services enable run.googleapis.com sqladmin.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com aiplatform.googleapis.com
```

## 2. Create the database

This takes about 10 minutes. The admin (`postgres`) password is generated here and kept only in a git-ignored file.

```powershell
New-Item -ItemType Directory -Force deploy\out.local | Out-Null
$DBPASS = -join ((48..57 + 97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
[IO.File]::WriteAllText("$PWD\deploy\out.local\postgres-password", $DBPASS)

gcloud sql instances create $INSTANCE --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-custom-2-7680 --region=$REGION --storage-size=10 --root-password=$DBPASS
gcloud sql databases create fftrust --instance=$INSTANCE
```

## 3. Generate the app's secrets

Creates three least-privilege database logins (the app refuses to start with an owner or `postgres` login), their connection strings, and sign-in keys for the analyst and responder accounts. The incident keys must match the simulated incidents you load in step 6 (a flood and a tsunami here).

```powershell
node deploy/prepare.mjs --project $PROJECT --region $REGION --instance $INSTANCE --incidents sim-flood-rich-s42,sim-tsunami-rich-s42
```

It writes the two sign-in keys only to `deploy\out.local\access-keys.txt`; it does not print them. The generator refuses to overwrite an existing secret file. Everything in `deploy\out.local` is git-ignored: never commit it or put it in CI logs. Give each key only to its intended user through a private channel.

## 4. Start the Cloud SQL Auth Proxy (a tunnel from your machine to the database)

Leave this running in its own PowerShell window until step 6 is done. The token lasts about an hour; if a later step says "authentication failed" or the tunnel dies, run the same command again.

```powershell
docker network create ffnet
$TOKEN = gcloud auth print-access-token
docker run --rm --name sqlproxy --network ffnet -p 127.0.0.1:5433:5433 gcr.io/cloud-sql-connectors/cloud-sql-proxy:2 --token $TOKEN --address 0.0.0.0 --port 5433 $CONN
```

## 5. Create the tables, then the three app logins

New window (re-run the variables from step 0). The first command applies every migration as `postgres`; the second loads the small labelled fictional fixtures.

```powershell
$DBPASS = Get-Content deploy\out.local\postgres-password -Raw
docker run --rm --network ffnet -v "${PWD}\db:/db:ro" -e PGHOST=sqlproxy -e PGPORT=5433 -e PGUSER=postgres -e PGPASSWORD=$DBPASS -e PGDATABASE=fftrust -e FT_MODULES=all --entrypoint bash postgis/postgis:16-3.4 /db/scripts/migrate.sh
docker run --rm --network ffnet -v "${PWD}\db:/db:ro" -e PGHOST=sqlproxy -e PGPORT=5433 -e PGUSER=postgres -e PGPASSWORD=$DBPASS -e PGDATABASE=fftrust --entrypoint bash postgis/postgis:16-3.4 /db/scripts/load-fixtures.sh
docker run --rm --network ffnet -v "${PWD}\deploy\out.local:/o:ro" -e PGHOST=sqlproxy -e PGPORT=5433 -e PGUSER=postgres -e PGPASSWORD=$DBPASS -e PGDATABASE=fftrust postgis/postgis:16-3.4 psql -v ON_ERROR_STOP=1 -f /o/roles.sql
```

Run the third command only once: it fails if the logins already exist.

## 6. Load the simulated incidents (the data the pages show)

The simulator and route planner read a `.env` in the folder you run them from and connect to `127.0.0.1`, so write one here (it is git-ignored) that points at the tunnel:

```powershell
@"
FT_DB_NAME=fftrust
FT_DB_OWNER=postgres
FT_DB_PASSWORD=$DBPASS
FT_DB_PORT=5433
"@ | Set-Content -Encoding ascii .env
```

Then load a flood and a tsunami, with the end of the incident set to now so the evidence looks live:

```powershell
$NOW = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
npm run sim -- --hazard flood --preset rich --seed 42 --end-at $NOW
npm run sim -- --hazard tsunami --preset rich --seed 42 --end-at $NOW
npm run routes:plan -- --all
```

The incident keys these create are `sim-flood-rich-s42` and `sim-tsunami-rich-s42`, the ones the sign-in keys from step 3 are allowed to see. Delete the `.env` file afterwards: it holds the admin password.

```powershell
Remove-Item .env
```

## 7. Secrets and the service account

```powershell
gcloud iam service-accounts create feelfree-app --display-name "FeelFree Cloud Run"
foreach ($role in "roles/aiplatform.user","roles/cloudsql.client") { gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $role --condition=None }

foreach ($s in @{ "app-read-url"="app-read-url"; "app-ingest-url"="app-ingest-url"; "app-review-url"="app-review-url"; "app-accounts"="app-accounts" }.Keys) {
  gcloud secrets create $s --data-file="deploy\out.local\$s"
  gcloud secrets add-iam-policy-binding $s --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor
}
```

## 8. Deploy the backend to Cloud Run

Cloud Build builds the `Dockerfile` in this repository (React app + Node server). `.gcloudignore` limits the uploaded source archive to build inputs; `.dockerignore` limits the Docker context. Before deploying, inspect the archive list with `gcloud meta list-files-for-upload` and confirm it contains no local secrets. The first run asks whether to create an Artifact Registry repository: answer `Y`.

`APP_ORIGIN` and `PUBLIC_BASE_URL` must be the **Vercel** address (the only address browsers use). You do not know it yet, so deploy once with a placeholder and update it in step 9:

```powershell
$VERCEL = "https://REPLACE-ME.vercel.app"

gcloud run deploy $SERVICE --source . --region $REGION --allow-unauthenticated --service-account $SA --min-instances 1 --max-instances 1 --memory 1Gi --add-cloudsql-instances $CONN `
  --set-secrets "APP_READ_DATABASE_URL=app-read-url:latest,APP_INGEST_DATABASE_URL=app-ingest-url:latest,APP_REVIEW_DATABASE_URL=app-review-url:latest,APP_ACCOUNTS=app-accounts:latest" `
  --set-env-vars "AI_PROVIDER=vertex,GOOGLE_CLOUD_PROJECT=$PROJECT,GOOGLE_CLOUD_LOCATION=global,AI_THINKING_LEVEL=low,AI_DAILY_CALL_LIMIT=300,LIVE_ENABLED=false,APP_SECURE_COOKIES=true,TRUST_PROXY=true,APP_ORIGIN=$VERCEL,PUBLIC_BASE_URL=$VERCEL,DEFAULT_TIME_ZONE=UTC"
```

Why these settings:

- `--min-instances 1 --max-instances 1`: this reduces cross-instance session failures while sessions and counters live in memory. It does not preserve sessions across restarts or deployments, and it does not make rate limits global. Keep this cap until the API work introduces shared state. Cloud Run can briefly have old and new revisions during rollout.
- `LIVE_ENABLED=false`: voice needs a WebSocket, which Vercel cannot proxy. Leave it off for the bug bounty.
- `AI_SEND_USER_CONTENT` is not set, so user-written text is not sent to the model. Set it to `true` only if you accept that.
- No API key anywhere: Vertex AI uses the service account.

When it finishes, copy the **Service URL** and check it directly:

```powershell
$URL = gcloud run services describe $SERVICE --region $REGION --format "value(status.url)"
$URL
curl.exe -s "$URL/api/features"
```

You should see JSON. (A POST from this address would be refused until `APP_ORIGIN` is right: that is expected.)

## 9. Point Vercel at it

1. Confirm that both the `/api` rewrite and CSP WebSocket host in `frontend/vercel.json` match the Cloud Run host (without `https://`). Run `node frontend/scripts/check-vercel.mjs`; the build also enforces this. Commit and push the reviewed release branch.
2. In Vercel: **Add New > Project**, import the repository, then set:
   - Root Directory: `frontend`
   - Production Branch: the reviewed release branch, currently `ahsan` (Project Settings > Git)
   - Build Command: `npm run vercel-build` (the framework preset may show it as an override: set it)
   - Output Directory: `dist`
3. Deploy. Note the production address, for example `https://feelfree-xyz.vercel.app`.
4. Tell the backend about that address:

```powershell
$VERCEL = "https://feelfree-xyz.vercel.app"
gcloud run services update $SERVICE --region $REGION --update-env-vars "APP_ORIGIN=$VERCEL,PUBLIC_BASE_URL=$VERCEL"
```

If you attach a custom domain later, repeat step 4 with that domain.

## 10. Check it works

- Run the read-only header and proxy check:
  ```powershell
  node deploy/check-live.mjs --frontend $VERCEL --backend $URL
  ```
- Open the Vercel address. The area pages should load incident data.
- `curl.exe -s https://<vercel-address>/api/features` returns the same JSON as the Cloud Run address.
- Sign in with the analyst key from step 3. The sign-in only works from the Vercel address.
- Open the Evidence-age views (heat map, timeline, decay) on a simulated incident.
- Ask an "Explain" question to confirm Gemini works. Errors are in `gcloud run services logs read $SERVICE --region $REGION --limit 50`.
- In a private test environment, check sign-in, logout, analyst/responder separation, and that an unauthenticated user cannot access staff endpoints. Do not use real incident records for these checks.

## Security release gate

- On the exact commit being deployed, run `node deploy/check-repo-security.mjs`, `node frontend/scripts/check-vercel.mjs`, `npm ci`, `npm --prefix frontend ci`, `npm test`, `npm --prefix frontend test`, `npm --prefix frontend run build`, `npm audit --omit=dev --audit-level=high`, `npm --prefix frontend audit --omit=dev --audit-level=high`, and `docker build --pull --tag signal-security-check .`. Review any failures before deployment.
- Confirm the Cloud Run revision uses the intended service account, only the four named Secret Manager secrets, `APP_SECURE_COOKIES=true`, and `APP_ORIGIN`/`PUBLIC_BASE_URL` equal to the active Vercel origin. Check the live response with `deploy/check-live.mjs` after both deployments.
- Run the backend integration tests with two incidents and separate analyst/responder accounts, including attempts to read or review a record from the wrong incident. The API team's incident-scoping work must pass before private evidence is loaded.
- Keep uploads and staff use limited to simulated scenarios until raw-file storage survives instance replacement and sessions, rate limits, and account revocation are shared or otherwise durable. These need API changes; deployment settings alone cannot make them reliable.
- Enable cloud billing alerts and review Cloud Run/Vertex AI usage regularly. Local counters reset when an instance restarts.

## Known limits

- A redeploy or crash signs everyone out. Cloud Run session affinity cannot guarantee an in-memory session will survive an instance change. Do not remove the one-instance cap until sessions are shared across instances.
- Uploaded import files are stored on the instance's temporary disk. A restart can make a pending import uncommittable. Do not use this deployment for durable private uploads until the backend moves raw files to durable restricted storage.
- API and AI rate limits are process-local, and the public Cloud Run URL is reachable directly. Vercel firewall rules can reduce traffic to the site, but they cannot enforce a complete API quota while direct Cloud Run access remains. Add a shared backend limiter or put Cloud Run behind a controlled load balancer with edge rules before scaling or treating limits as abuse protection.
- The generated analyst and responder access keys are shared by role. Before giving access to real staff, switch to individual identities and an auditable rotation/revocation process in the API. Rotate existing keys if they were printed into an accessible terminal or deployment log by an older generator.
- Vercel gives a proxied request limited time: a slow AI answer can come back as a gateway error. Retry once.
- Map pictures are loaded straight from the tile servers in `WEB_MAP_HOSTS` and `frontend/vercel.json` (Esri, OpenTopoMap). Those providers see which area people look at and have their own usage terms. Set `WEB_MAP_HOSTS=none` (and remove them from `vercel.json`) to turn that off.
- Fixture and simulator data represent simulated scenarios; the database profile stays `dev`.

## Troubleshooting

- `PERMISSION_DENIED` from Cloud Build on the first deploy: grant the build account its role, then deploy again.
  ```powershell
  $NUM = gcloud projects describe $PROJECT --format "value(projectNumber)"
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$NUM-compute@developer.gserviceaccount.com" --role roles/cloudbuild.builds.builder --condition=None
  ```
- Container fails to start with a message about database logins: verify the Secret Manager version and IAM binding metadata without printing secret contents. Rotate a malformed secret through a new version.
- Sign-in works on Cloud Run but not on Vercel: `APP_ORIGIN` does not exactly equal the Vercel address (no trailing slash, `https`).
- Everything on the Vercel site says "Not found" for `/api`: the rewrite in `frontend/vercel.json` still points at the wrong host.

## Clean-up after the event

```powershell
gcloud run services delete $SERVICE --region $REGION
gcloud sql instances delete $INSTANCE
foreach ($s in "app-read-url","app-ingest-url","app-review-url","app-accounts") { gcloud secrets delete $s --quiet }
docker rm -f sqlproxy; docker network rm ffnet
Remove-Item -Recurse -Force deploy\out.local
```
