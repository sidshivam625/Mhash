# Staff sign-in with Google

Analysts and first-hand responders sign in with a Google account. There are no access keys any more. Public pages never need a sign-in.

**How it works.** *Staff sign-in → Continue with Google* sends the browser to Google; Google sends it back to `/api/auth/google/callback`; the server swaps the one-time code for an ID token (over TLS, with its client secret), checks it is for this app and a verified e-mail, looks the e-mail up in the staff list, and starts its own HttpOnly session. No Google script runs in the page, so the page's strict Content-Security-Policy is unchanged. The code is in [`app/auth.js`](../app/auth.js).

**Who gets in is decided on the server only**, by this configuration (nothing chosen in the page grants anything):

| Variable | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID` | the OAuth client's ID (not secret) |
| `GOOGLE_CLIENT_SECRET` | the OAuth client's secret (keep in Secret Manager) |
| `AUTH_USERS` | JSON list of people: `[{"email":"a@gmail.com","role":"analyst"},{"email":"b@gmail.com","role":"responder","incidents":["demo-flood-01"]}]`. `incidents` defaults to every incident; `actor_key` and `name` are optional |
| `AUTH_DEFAULT_ROLE` | optional: every verified Google account gets this role (`analyst` or `responder`) |
| `AUTH_ALLOWED_DOMAINS` | optional, comma separated: narrows `AUTH_DEFAULT_ROLE` to these e-mail domains, e.g. `manipal.edu` |

An account that is on neither list is refused with a plain message. With none of `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` set, staff sign-in is simply off and the staff screens stay closed.

For local development only, `AUTH_MODE=demo` shows role buttons with no sign-in. The server refuses to start that way on an HTTPS deployment (`APP_SECURE_COOKIES=true`) unless `ALLOW_DEMO_ON_PUBLIC=true` is set on purpose.

## 1. Create the OAuth client (once, in the Google Cloud console)

This has to be done by a person in the console (Google does not offer it through `gcloud` for web sign-in).

1. Project **feelfree-511622** → *APIs & Services* → *OAuth consent screen* (*Google Auth Platform*). User type **External**. App name `SIGNAL`, your support e-mail. Scopes: only `openid`, `email`, `profile` (none are sensitive, so no Google review is needed).
2. Publishing status:
   - **Testing**: only the e-mail addresses you add as *Test users* can sign in (up to 100). Good for a hackathon; it is a second allow-list on top of `AUTH_USERS`.
   - **In production**: any Google account can reach the consent screen, but still only the staff list gets in.
3. *Credentials* → *Create credentials* → *OAuth client ID* → **Web application**. Under *Authorised redirect URIs* add exactly:
   - `https://feelfree-signal.vercel.app/api/auth/google/callback` (the address people use: the Vercel alias, not a per-deployment address)
   - `http://localhost:3000/api/auth/google/callback` and `http://localhost:5173/api/auth/google/callback` (local development; Google accepts `http://localhost`)
4. Copy the **Client ID** and **Client secret**. Do not paste the secret into chat, a commit or a log.

## 2. Put the secret in Secret Manager and configure Cloud Run

```powershell
# the secret: paste it when prompted, it is not echoed or stored in shell history
$secret = Read-Host -AsSecureString "Google client secret"
[Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)) | gcloud secrets create google-client-secret --data-file=-

# who may sign in (JSON; a secret keeps the commas and quotes out of the command line)
'[{"email":"you@gmail.com","role":"analyst"},{"email":"teammate@gmail.com","role":"responder"}]' | gcloud secrets create auth-users --data-file=-

gcloud run services update feelfree --region asia-south1 `
  --update-secrets "GOOGLE_CLIENT_SECRET=google-client-secret:latest,AUTH_USERS=auth-users:latest" `
  --update-env-vars "GOOGLE_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com"
```

`APP_ORIGIN` and `PUBLIC_BASE_URL` must already be the Vercel address (they are, see [deploy.md](deploy.md)): the redirect address is built from `APP_ORIGIN`. The service account needs `roles/secretmanager.secretAccessor` (it already has it for the database secrets).

To change who may sign in later, add a new version (`gcloud secrets versions add auth-users --data-file=-`) and deploy a new revision (`gcloud run services update feelfree --region asia-south1 --update-env-vars "AUTH_REFRESH=$(Get-Date -UFormat %s)"`).

## 3. Local development

```bash
# .env (or the shell): either demo roles,
AUTH_MODE=demo
# or real Google sign-in against the localhost redirect URI above
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
AUTH_USERS=[{"email":"you@gmail.com","role":"analyst"}]
```

`APP_ORIGIN` must match the address you open in the browser (for example `http://localhost:5173` when using the Vite dev server).

## What to know

- **Roles share registered database actors** (`workspace-analyst`, `workspace-responder`), so the audit trail names the role, not the person. Give a person their own `actor_key` (a row in `ops.actors`) in `AUTH_USERS` if you need per-person history or the "another reviewer must review this" rule to work between two analysts.
- **Sessions live in memory** on the single Cloud Run instance. A restart or redeploy signs everyone out, which is the safe direction.
- **Googlemail/dots:** e-mail addresses are compared case-insensitively and exactly. List the address the person actually signs in with.
- **Troubleshooting.** `redirect_uri_mismatch` at Google: the redirect URI in the console is not exactly `APP_ORIGIN` + `/api/auth/google/callback`. `Access blocked` at Google in Testing mode: add the person as a test user. "Not on the staff list": add the e-mail to `AUTH_USERS`. "Took too long": the sign-in was opened in another window or lasted more than ten minutes; try again.
- **Not yet tested against real Google.** The server flow is tested end to end against a fake Google (`app/tests/google-auth.test.js`) and the redirect to Google was checked in a browser, but the first real sign-in needs the client from step 1.
