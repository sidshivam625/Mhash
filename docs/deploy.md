# Deploying from the `bugbounty` branch

Backend (API + database) on Google Cloud: **Cloud Run + Cloud SQL**. Frontend on **Vercel**. Both are built from this branch.

```
Browser -> Vercel (static React app, rewrites /api/* to Cloud Run) -> Cloud Run (Node server) -> Cloud SQL (Postgres + PostGIS)
                                                                                         \-> Vertex AI (Gemini) with the service account, no key file
```

The browser only ever talks to the Vercel address, so session cookies and the same-origin check on POST requests keep working.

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

It prints the two sign-in keys. They are also in `deploy\out.local\access-keys.txt`. Everything in `deploy\out.local` is git-ignored: never commit it.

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
foreach ($role in "roles/aiplatform.user","roles/cloudsql.client","roles/secretmanager.secretAccessor") { gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$SA" --role $role --condition=None }

foreach ($s in @{ "app-read-url"="app-read-url"; "app-ingest-url"="app-ingest-url"; "app-review-url"="app-review-url"; "app-accounts"="app-accounts" }.Keys) {
  gcloud secrets create $s --data-file="deploy\out.local\$s"
}
```

## 8. Deploy the backend to Cloud Run

Cloud Build builds the `Dockerfile` in this repository (React app + Node server). The first run asks whether to create an Artifact Registry repository: answer `Y`.

`APP_ORIGIN` and `PUBLIC_BASE_URL` must be the **Vercel** address (the only address browsers use). You do not know it yet, so deploy once with a placeholder and update it in step 9:

```powershell
$VERCEL = "https://REPLACE-ME.vercel.app"

gcloud run deploy $SERVICE --source . --region $REGION --allow-unauthenticated --service-account $SA --min-instances 1 --max-instances 1 --memory 1Gi --add-cloudsql-instances $CONN `
  --set-secrets "APP_READ_DATABASE_URL=app-read-url:latest,APP_INGEST_DATABASE_URL=app-ingest-url:latest,APP_REVIEW_DATABASE_URL=app-review-url:latest,APP_ACCOUNTS=app-accounts:latest" `
  --set-env-vars "AI_PROVIDER=vertex,GOOGLE_CLOUD_PROJECT=$PROJECT,GOOGLE_CLOUD_LOCATION=global,AI_THINKING_LEVEL=low,AI_DAILY_CALL_LIMIT=300,LIVE_ENABLED=false,APP_SECURE_COOKIES=true,TRUST_PROXY=true,APP_ORIGIN=$VERCEL,PUBLIC_BASE_URL=$VERCEL,DEFAULT_TIME_ZONE=UTC"
```

Why these settings:

- `--min-instances 1 --max-instances 1`: sign-in sessions and rate limits live in the server's memory, so there must be exactly one always-on instance.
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

1. In `frontend/vercel.json`, replace **both** `REPLACE_WITH_BACKEND_HOST` placeholders with the Cloud Run host (the Service URL without `https://`, for example `feelfree-abc123-el.a.run.app`). Commit and push to `bugbounty`. The build refuses to run while a placeholder is left, on purpose.
2. In Vercel: **Add New > Project**, import the repository, then set:
   - Root Directory: `frontend`
   - Production Branch: `bugbounty` (Project Settings > Git)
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

- Open the Vercel address. The area pages should load incident data.
- `curl.exe -s https://<vercel-address>/api/features` returns the same JSON as the Cloud Run address.
- Sign in with the analyst key from step 3. The sign-in only works from the Vercel address.
- Open the Evidence-age views (heat map, timeline, decay) on a simulated incident.
- Ask an "Explain" question to confirm Gemini works. Errors are in `gcloud run services logs read $SERVICE --region $REGION --limit 50`.

## Known limits

- One instance: a redeploy or a crash signs everyone out.
- Uploaded import files are stored on the instance's temporary disk and are lost when it restarts.
- Vercel gives a proxied request limited time: a slow AI answer can come back as a gateway error. Retry once.
- Map pictures are loaded straight from the tile servers in `WEB_MAP_HOSTS` and `frontend/vercel.json` (Esri, OpenTopoMap). Those providers see which area people look at and have their own usage terms. Set `WEB_MAP_HOSTS=none` (and remove them from `vercel.json`) to turn that off.
- Fixture and simulator data are labelled fictional; the database profile stays `dev`.

## Troubleshooting

- `PERMISSION_DENIED` from Cloud Build on the first deploy: grant the build account its role, then deploy again.
  ```powershell
  $NUM = gcloud projects describe $PROJECT --format "value(projectNumber)"
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$NUM-compute@developer.gserviceaccount.com" --role roles/cloudbuild.builds.builder --condition=None
  ```
- Container fails to start with a message about database logins: a secret has the wrong content. Check `gcloud secrets versions access latest --secret app-read-url` (it must start with `postgresql://svc_read:` and contain `?host=/cloudsql/`).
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
