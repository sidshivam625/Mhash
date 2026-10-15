# SIGNAL frontend

React 19 + TypeScript + Vite. It is a client of the Node API in `../app`; there is no mock data. The Node server
serves the built files, so in production there is one origin and no CORS.

## Run it

From the repository root:

```bash
npm run web:install        # once
npm run web:build          # builds frontend/dist, which `npm start` serves at http://127.0.0.1:3000
```

For development with hot reload, run the API and Vite side by side:

```bash
# terminal 1: the API, told to accept requests from the Vite origin
APP_ORIGIN=http://localhost:5173 npm start
# terminal 2
npm run web:dev            # http://localhost:5173, proxies /api (including the voice WebSocket) to :3000
```

(PowerShell: `$env:APP_ORIGIN="http://localhost:5173"; npm start`.) Use `VITE_API_PROXY` if the API is not on port 3000.

Checks: `npm run web:test` (Vitest) and `npm run web:build` (type-checks, then builds).

## Layout

```
src/
  api/          typed client: http.ts (the only fetch), workspaceApi.ts, publicApi.ts, types/ (server JSON shapes)
  app/          App.tsx (providers + routes), routes.tsx (path -> page), navigation.ts (the one list of screens + roles)
  state/        React contexts: session, incident, language, theme, toasts, report dialog
  hooks/        useAsync, usePolling, useStoredState, usePublicView, useOverview, usePinnedPlaces, usePlaceAlerts, useVoice ...
  lib/          pure logic with tests: time, geo, plusCode, alerts, audio, mapProjection, evidence formatting
  components/   ui/ (Button, Panel, Badge, Dialog, DataTable ...), layout/ (shell, sidebar, top bar), map/, badges.tsx
  features/     public/ (+ foryou/ panels), evidence/ (shared tiles, drawer, ledger), analyst/, responder/, report/, card/
  styles/       tokens.css (colours, spacing, both themes), ui.css, layout.css, features.css
```

## Conventions

- **Every request goes through `api/http.ts`.** Add an endpoint by adding a typed function in `workspaceApi.ts` or
  `publicApi.ts`; the response type goes in `api/types/`. The server rejects unknown request fields, so send exactly
  what the endpoint documents.
- **One list of screens.** `app/navigation.ts` says which roles see which path; `app/routes.tsx` maps paths to pages.
- **Styling is CSS classes using the tokens** (`var(--color-...)`). Change a colour in `tokens.css`, not in a component.
  No inline style except for computed values (map and timeline positions). The server's Content-Security-Policy
  forbids inline `<style>` and external fonts.
- **Pure logic goes in `lib/` with a test.** Components stay thin.
- **Loading, error and empty states are never skipped:** use `useAsync` with `LoadingBlock` / `ErrorState` / `EmptyState`.
- **Times are shown in the incident's own time zone** (`time_zone` on the API responses), never the viewer's guess.
- **Hiding a screen is not security.** `RequireRole` is a courtesy; the server checks the session on every request.

## Where the behaviour is specified

`../docs/public-features.md` (public features), `../docs/application.md` (ingestion, review, replay),
`AGENTS.md` (rules for people and agents working in this folder).
