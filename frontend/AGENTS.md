# Frontend workspace rules — SIGNAL

These rules apply to `frontend/` and everything under it.

## What this is
The frontend for SIGNAL, a disaster information trust system. It shows how old evidence is, where sources disagree and
where nobody is reporting. It is an evidence-assessment product. It never says a place, road or route is safe, and it
does not predict disasters.

## Roles (the server is the authority)
- **Public** (no sign-in): For you, Situation overview, Reports by source, Area status, Followed incidents, and the
  "share an observation" dialog (observations wait for review).
- **Analyst** (Google sign-in): the above plus Analysis overview, Evidence explorer, Review queue, Historical replay,
  Source health, Import desk.
- **First-hand responder** (Google sign-in): For you, Situation overview, Evidence explorer, My field tasks, Submit
  observation, My submissions. Responders do **not** get the analyst-only screens, because the server refuses those
  endpoints to them. If the backend's permissions change, change `src/app/navigation.ts` to match.
- Roles come from the server's session. Never describe a hidden menu item or route guard as a security boundary.

## Rules
- Work inside `frontend/`. The API contract lives in `../app`; do not change it from here without saying so.
- Every request goes through `src/api/http.ts`. Types for server responses live in `src/api/types/`. There are no mock
  adapters: do not invent data, live notifications, map feeds or successful uploads.
- Keep timestamp semantics apart: `observed_end` (when it was true), received time, and the cutoff the view was built
  at. A replay never shows what arrived or was reviewed after its cutoff.
- Unknown stays unknown: no guessed times, no "all clear", no colour-only status. Status is text plus an icon.
- Styling uses the tokens in `src/styles/tokens.css` through CSS classes. The server's CSP forbids inline `<style>`,
  external fonts and external scripts. Computed positions may use the `style` prop.
- Never put secrets in `VITE_*` variables or in code; anything shipped to a browser is public. The app holds no keys.
- Treat everything from the server as untrusted text: render it as text, never as HTML.
- Pure logic goes in `src/lib/` with a test. Components stay small; one screen = one file plus shared pieces.
- Include loading, empty, error, stale/offline, pending-review and success states where relevant. Keep it keyboard
  accessible and usable at phone width.
- Do not add dependencies without saying why.

## Verification
Run `npm run test` and `npm run build` (type-check + build). For anything visible, open it in a browser at desktop and
narrow widths and exercise each role. Report what was run, what passed, and what was not checked.
