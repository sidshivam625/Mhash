# PROJECT_STATUS — SIGNAL frontend

**Last updated:** 2026-10-15

| Area | Status | Where |
|---|---|---|
| Typed API client (no mocks) | Done | `src/api/` |
| Session, incident, language, theme, toast, report contexts | Done | `src/state/` |
| App shell, role-aware navigation, router | Done | `src/app/`, `src/components/layout/` |
| UI primitives and tokens (light/dark/auto) | Done | `src/components/ui/`, `src/styles/` |
| For you: changes, my places + alerts, location + Plus Code, route, silence, checker, ask, explain, share card | Done, checked in browser except voice/screenshots | `src/features/public/foryou/` |
| Situation, reports by source, area status, followed incidents | Done | `src/features/public/` |
| Analysis, evidence explorer, review queue, replay, source health, import desk | Done (import/review submit covered by API integration tests) | `src/features/analyst/`, `src/features/evidence/` |
| Field tasks, submit observation (with on-device drafts), my submissions | Done | `src/features/responder/`, `src/features/report/` |
| Share-card landing page `/c/:code` | Done | `src/features/card/` |
| Tests | 29 (API client, time, Plus Code, geometry, alerts, audio, storage, evidence formatting) | `src/**/*.test.ts` |

Backend contract still missing for: creating field verification tasks (the prototype had a "dispatch task" dialog; the
API has no endpoint, so it was removed rather than faked), and a "my submissions" query (the device remembers its own
claim ids instead).
