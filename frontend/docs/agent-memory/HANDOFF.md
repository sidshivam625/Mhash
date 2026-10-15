# HANDOFF — SIGNAL frontend

**Last updated:** 2026-10-15 · **Branch:** `siddhant` (merged with `main`, which carries the earlier `priyali-clean` work)

## State
The frontend is a real client of the Node API in `../app`. The earlier mock-driven prototype (mock services, invented
evidence statuses, demo role switcher, string-based view routing, inline styles) was replaced; its design tokens and
three-mode theme were kept. It lives in git history on `priyali-clean` / `main` if anything needs recovering.

Built and verified against simulated incidents in a browser: For you (changes, my places, location, route, silence,
message checker, explain, share card), analyst Analysis / Review / Source health / Replay, responder Submit observation /
Field tasks / My submissions, and the role guard. Tests: 29 Vitest tests (`npm run web:test`), type-check + build clean.

## Run
See `frontend/README.md`. In short: `npm run web:build` from the repo root, then `npm start`; or `APP_ORIGIN=http://localhost:5173 npm start`
plus `npm run web:dev`.

## Not verified / known gaps
- Voice (needs `LIVE_ENABLED=true`, a Google project, and a microphone) and screenshot reading were not exercised in a browser.
- Import desk and the review "submit" path were exercised by the API integration tests, not clicked through.
- The Analysis map shows labels on hover when there are many places; there is no basemap by design.
- No component-level tests yet beyond the API client and `lib/`; the highest-value next ones are `ObservationForm` and `MyPlacesPanel`.
- Uncached evidence snapshots are slow on big incidents (database side; see `docs/public-features.md`).

## Do not change without deciding it deliberately
- Never say anything is safe. Keep observed / received / cutoff times separate. Unknown stays unknown.
- Roles follow the server's permissions (`src/app/navigation.ts`). Hiding a screen is not security.
- No secrets in the browser; no external fonts or inline `<style>` (the server's CSP blocks them).
