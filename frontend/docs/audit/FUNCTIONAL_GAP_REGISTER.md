# Deliverable D — Functional Gap Register

> **Audit scope:** `D:\HACKATHON\MHASH\FeelFree\frontend` · Branch `priyali-clean`
> **Date:** 2026-10-15

## Gap classification

| Severity | Meaning |
|---|---|
| 🔴 **BLOCKED** | Cannot function without external dependency (backend, auth, external API) |
| 🟠 **PARTIAL** | Feature exists but is incomplete or degraded |
| 🟡 **INERT** | UI element is visible but has zero interactive behavior |
| ⚪ **DEFERRED** | Documented as intentionally out-of-scope for MVP |

---

## Register

### Architecture & Infrastructure

| ID | Gap | Severity | Component(s) | Detail |
|---|---|---|---|---|
| GAP-01 | No URL-based routing | 🟠 PARTIAL | `App.tsx`, `DemoRoleContext.tsx` | All navigation is state-driven. No `react-router`. URLs are not shareable, not bookmarkable, and browser back/forward does not work. `FRONTEND_ARCHITECTURE.md` specifies path routes. |
| GAP-02 | No real backend API integration | 🔴 BLOCKED | All services (`evidenceService`, `taskService`, `observationService`, `sourceService`, `incidentService`) | 100% of data comes from `src/mocks/` via `simulateNetworkDelay`. `apiClient.ts` defines the boundary but no `fetch()` calls exist. |
| GAP-03 | No authentication or session management | 🔴 BLOCKED | `DemoRoleContext.tsx` | Role selection is a client-side toggle. No login flow, token, or session exists. `SECURITY_CHECKLIST.md` acknowledges this. |
| GAP-04 | No offline/stale detection | 🟠 PARTIAL | Global | `OfflineBanner` component referenced in `COMPONENT_CATALOG.md` but no implementation file found. No `navigator.onLine` listener. |
| GAP-05 | No test suite | 🟠 PARTIAL | — | No test files. No `vitest` or `jest` configuration. `package.json` has no test script. |

### Data & State Persistence

| ID | Gap | Severity | Component(s) | Detail |
|---|---|---|---|---|
| GAP-06 | All state resets on refresh | 🟠 PARTIAL | All services | `tasksDatabase`, `submissionsDatabase`, `followedIncidentIds` exist only in memory. Theme mode is the only persisted state (`localStorage`). |
| GAP-07 | Followed incidents not synced | ⚪ DEFERRED | `IncidentContext.tsx` | Documented as local-only until backend persistence API. Toast explicitly says "No remote notification server connected". |
| GAP-08 | Submission review workflow has no backend | 🔴 BLOCKED | `observationService.ts`, `MySubmissionsPage` | Observations are added with `pending_review` but no review/accept/reject flow exists. Status never transitions. |

### UI & UX

| ID | Gap | Severity | Component(s) | Detail |
|---|---|---|---|---|
| GAP-09 | Media upload is inert | 🟡 INERT | `SubmitObservationPage.tsx` | Drag-and-drop area is a visual placeholder labelled "Prototype". No file handler or upload logic. |
| GAP-10 | Metric cards display hardcoded values | 🟡 INERT | `SituationOverviewPage.tsx` | "Active Advisories: 04", "Needs Reconfirmation: 06", "Unresolved Conflicts: 02", "Available Shelters: 47" are static strings, not computed from evidence data. |
| GAP-11 | Trust Index & heuristic scores are static | 🟡 INERT | `AnalysisOverviewPage.tsx` | `84/100`, `Freshness 0.42`, `Conflict 0.67` are hardcoded constants not labelled as demo placeholders. |
| GAP-12 | "Save Draft" has no persistence | 🟠 PARTIAL | `SubmitObservationPage.tsx` | Toast says "saved locally" but no draft is actually stored. Navigating away loses form state. |
| GAP-13 | Push/SMS alert preferences are inert | 🟡 INERT | `FollowedIncidentsPage.tsx` | Labels reference notification preferences but no toggle or configuration exists. |
| GAP-14 | No visible focus ring styles | 🟠 PARTIAL | `globals.css` / all buttons | `aria-*` attributes present but `:focus-visible` styles not systematically defined. Keyboard-only users may not see focus state. |
| GAP-15 | No mobile navigation | 🟠 PARTIAL | `AppShell.tsx`, — | `COMPONENT_CATALOG.md` specifies `MobileNav`. No implementation file exists. Sidebar has fixed width. |

### Map

| ID | Gap | Severity | Component(s) | Detail |
|---|---|---|---|---|
| GAP-16 | Map features use synthetic coordinates | ⚪ DEFERRED | `IllustrativeMapPanel.tsx` | All 6 features have `isSyntheticLocation: true`. Coordinates are illustrative placeholders near Tohoku coast. |
| GAP-17 | No dynamic feature loading | 🔴 BLOCKED | `IllustrativeMapPanel.tsx` | Features are hardcoded in `MOCK_MAP_FEATURES` array. No API call to load real geospatial data. |

### Missing components from catalog

| ID | Gap | Severity | Expected Component | Detail |
|---|---|---|---|---|
| GAP-18 | `Timeline` component missing | 🟠 PARTIAL | `Timeline` | `COMPONENT_CATALOG.md` specifies "Order reports and lifecycle changes". No standalone `Timeline` component exists; timeline cards are inline JSX in `SituationOverviewPage`. |
| GAP-19 | `OfflineBanner` missing | 🟠 PARTIAL | `OfflineBanner` | Catalogued but not implemented. |
| GAP-20 | `MobileNav` missing | 🟠 PARTIAL | `MobileNav` | Catalogued but not implemented. |
| GAP-21 | `ConfirmDialog` missing | 🟠 PARTIAL | `ConfirmDialog` | Catalogued but not implemented. `Modal` used as partial substitute. |

---

## Summary

| Severity | Count |
|---|---|
| 🔴 BLOCKED (needs backend) | 4 |
| 🟠 PARTIAL (incomplete frontend) | 11 |
| 🟡 INERT (visual-only element) | 4 |
| ⚪ DEFERRED (documented scope exclusion) | 2 |
| **Total gaps** | **21** |
