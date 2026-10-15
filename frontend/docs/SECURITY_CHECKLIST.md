# Frontend security and bug-bounty readiness checklist

Security is end-to-end: frontend controls improve UX, but backend APIs, database policies and deployed configuration enforce trust boundaries. Test only systems and domains the team is explicitly authorised to test.

## Before integration
- [ ] No private/API/service-role/database credentials in source, HTML, static assets, public environment variables or browser bundle.
- [ ] `.env*` files are ignored except safe `.env.example`; scan repository/history for accidental secrets.
- [ ] Production builds don't ship source maps or debug controls unless deliberately configured.
- [ ] Dependencies are necessary, pinned/lockfile-managed and reviewed; run package audit/SCA in CI.
- [ ] Error messages don't render stack traces, secrets or raw backend internals.
- [ ] CSP and relevant security headers are configured at the server/hosting layer; test compatibility before enforcing a strict policy.

## Authorization and role boundaries
- [ ] Backend authenticates every private API and authorizes each resource/action server-side.
- [ ] Analyst-only or responder-only operations reject direct requests from unauthorized users, not merely hidden in the UI.
- [ ] Object IDs cannot be substituted to read or change another user's incident, task or submission (BOLA/IDOR).
- [ ] Responders may act only on permitted/assigned tasks and assets; client-supplied `userId`, role, review state or accepted flag is not trusted.
- [ ] General users have no report submission flow in current UX; server endpoints, if any, remain independently protected and out of scope for this role.
- [ ] Demo role switcher and mock mode are disabled or clearly segregated from production authentication.

## Input handling and XSS
- [ ] Render source text, notes, names and URLs as text by default; avoid unsafe HTML injection/`dangerouslySetInnerHTML`.
- [ ] Validate lengths, enum values, IDs, timestamps, numeric ranges and allowed URL schemes.
- [ ] Treat map popups, tooltip content, query parameters, imported JSON and API response strings as untrusted.
- [ ] Avoid open redirects and arbitrary URL navigation; allowlist protocols/domains when the product requires it.
- [ ] Forms have both client usability validation and server-side validation.

## API and operational controls (coordinate with backend)
- [ ] Rate limiting and abuse controls on public or expensive endpoints.
- [ ] Request size limits, pagination limits, query validation, timeouts and concurrency limits.
- [ ] CORS allowlist is narrow; CORS is not treated as authorization.
- [ ] Cookie-based sessions use Secure, HttpOnly and suitable SameSite; state-changing requests have CSRF protection as appropriate.
- [ ] Tokens are not stored in localStorage without a reviewed threat model; avoid persisting sensitive data in browser storage.
- [ ] Sensitive actions and review transitions are logged server-side with actor, target, action, timestamp and request ID; don't log secrets.
- [ ] Data is minimised; avoid exposing precise responder locations/identities to public users unless needed and authorised.
- [ ] Uploaded evidence/media (if later added) has size/type limits, server-side verification, malware scanning where appropriate, safe storage and non-public default access.

## Bug-bounty test ideas (authorised environment only)
- [ ] Direct-route access under each role.
- [ ] Substitute incident/task/submission IDs in requests and verify server denial.
- [ ] Submit invalid/oversized payloads and unexpected enum values.
- [ ] Test XSS strings in report/source/notes fields and query parameters.
- [ ] Test repeated requests, pagination extremes and rate-limit behaviour.
- [ ] Confirm production bundle contains no secrets, dev endpoints or debug role bypass.
- [ ] Confirm user A cannot view/change user B's submissions or assignments.
- [ ] Confirm rejected, unreviewed or duplicate observations cannot self-upgrade to accepted evidence.
- [ ] Confirm timestamps cannot be falsified to bypass workflow rules or change audit ordering.
- [ ] Confirm stale cached content is visibly stale after API failure; no fallback implies live freshness.

## Release criteria
- [ ] Build and type-check pass.
- [ ] Authz tests cover every protected backend route and resource ownership boundary.
- [ ] Security findings have owner/severity/fix/verification evidence.
- [ ] Mock data cannot be mistaken for live disaster evidence.
- [ ] Only assets and test actions explicitly permitted by the bug-bounty scope are tested.
