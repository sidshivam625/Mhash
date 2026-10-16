# Deliverable G — Feature Recommendations (Keep / Connect / Clarify / Consolidate / Remove)

> **Audit scope:** `D:\HACKATHON\MHASH\FeelFree\frontend` · Branch `priyali-clean`
> **Date:** 2026-10-15

---

## Classification

| Action | Meaning |
|---|---|
| **KEEP** | Feature works correctly in its current scope. Preserve as-is. |
| **CONNECT** | Feature works locally/mock but needs backend integration to be real. |
| **CLARIFY** | Feature exists but its behavior, labelling, or scope needs clarification. |
| **CONSOLIDATE** | Overlapping or duplicated functionality that should be merged. |
| **REMOVE** | Feature is misleading, broken, or adds no value in its current form. |

---

## Global architecture

| Item | Action | Rationale |
|---|---|---|
| `DemoRoleContext` role switching | KEEP | Clean 3-role state machine with proper view reset on role change. |
| `ThemeContext` (Light/Dark/System) | KEEP | Well-implemented with `localStorage` persistence, `matchMedia` listener, role-default fallbacks, and DOM `data-theme` sync. |
| `SecurityNoticeBanner` | KEEP | Essential safety communication for demo mode. |
| `apiClient.ts` mock adapter | CONNECT | Single integration boundary. When backend arrives, swap implementation behind `simulateNetworkDelay`. |
| CSS design tokens (`tokens.css`) | KEEP | 120+ properties providing comprehensive theming foundation. |
| `AppShell` + `Sidebar` + `TopBar` | KEEP | Consistent frame across all roles. |

---

## Public pages

| Item | Action | Rationale |
|---|---|---|
| `SituationOverviewPage` | KEEP | Map-first layout with critical updates panel fulfils public-facing overview requirement. |
| Metric cards (hardcoded values) | CLARIFY | Values ("04", "06", "02", "47") should either compute from `evidenceList` or be explicitly labelled as demo placeholders. Currently neither. |
| Critical update cards | KEEP | Clickable → drawer, correct evidence IDs, appropriate severity labels. |
| "Follow Incident" button | KEEP | Clear toast messaging about local-only limitation. |
| `OfficialUpdatesPage` | KEEP | Search + status + source filters all functional against mock data. |
| `AreaStatusPage` | KEEP | Displays entity cards with search filtering. |
| `FollowedIncidentsPage` | KEEP | Follow/unfollow works; "local watchlist" clearly stated. |
| Push/SMS alert preferences (text labels) | REMOVE | No toggle, no form, no backend. Presence implies a feature that doesn't exist. Replace with a single line: "Notifications require backend integration." |
| Timeline cards in overview | CLARIFY | Inline JSX, not the `Timeline` component specified in catalog. Should either be made into the reusable component or documented as intentional simplification. |

---

## Analyst pages

| Item | Action | Rationale |
|---|---|---|
| `AnalysisOverviewPage` | KEEP | Central workspace with claim selection, map, and navigation to all sub-pages. |
| Trust Index score (84/100) | CLARIFY | Static constant. Must be labelled as demo placeholder or removed. Displaying an unlabelled score implies real computation. |
| Heuristic indices (Freshness 0.42, Conflict 0.67) | CLARIFY | Same as above. |
| `EvidenceExplorerPage` | KEEP | Multi-dimensional filtering works correctly. `LoadingSkeleton` properly used. |
| `VerificationQueuePage` | KEEP | Task CRUD works in-memory. Filter by status and priority functional. |
| Task creation modal | KEEP | Pre-fills from evidence context. Saves to `tasksDatabase`. Toast confirms local scope. |
| `ReplayEvaluationPage` | KEEP | Temporal gating correctly enforces `availableAt <= cutoffTime`. Play/pause/step/reset all work. Core differentiator of SIGNAL. |
| `SourceHealthPage` | KEEP | Displays collector contact, observation age, cadence. Correctly distinguishes upstream silence from collector failure. |
| `EvidenceDetailDrawer` | KEEP | Comprehensive detail view with provenance, timestamps, reasons, and supporting evidence. |
| "Mark Reviewed" toggle | KEEP | Session-state toggle with bidirectional feedback. |

---

## Responder pages

| Item | Action | Rationale |
|---|---|---|
| `MyFieldTasksPage` | KEEP | Task list with "Start Observation" flow linking to submit page. |
| `SubmitObservationPage` | KEEP | Validates all required fields. "Unable to verify" path exists. Confirmation checkbox enforced. |
| "Save Draft" button | CLARIFY | Toast says "saved" but nothing is stored. Either implement `localStorage` draft or relabel as "Copy to clipboard" / remove. |
| Media upload placeholder | CLARIFY | Labelled as "Prototype" which is honest. Consider whether to keep the visual placeholder or replace with a simple text note to reduce false expectations. |
| `MySubmissionsPage` | KEEP | Shows submissions with `pending_review` status. Correctly reflects local session scope. |

---

## Map system

| Item | Action | Rationale |
|---|---|---|
| MapLibre GL JS integration | KEEP | Real GIS tiles (Terrain, Satellite) rendering correctly with zero API tokens. |
| `SimulatedMapCanvas` fallback | KEEP | Useful as offline/lightweight alternative and for demonstrations without tile network. |
| Surge Zone overlay | KEEP | GeoJSON polygon overlay. Fixed CARTO "API KEY REQUIRED" issue. |
| Engine toggle (MapLibre ↔ Vector) | KEEP | Provides deliberate choice. Could be auto-detected based on network in production. |
| Accessible Table fallback | KEEP | Important for accessibility compliance. Full data table with clickable rows. |
| Feature filters (All/Shelters/Hazards/Roads) | KEEP | Work correctly against type field. |
| Zoom controls (in/out/reset) | CONSOLIDATE | The external zoom buttons only affect the simulated renderer. MapLibre has native zoom. Should either drive MapLibre's `flyTo`/`zoomTo` or be hidden when MapLibre is active. |
| `MOCK_MAP_FEATURES` data | CONNECT | Replace with API-driven feature loading when backend is available. |

---

## Shared UI components

| Item | Action | Rationale |
|---|---|---|
| `StatusBadge` | KEEP | Used consistently across all pages. Covers all evidence states. |
| `MetricCard` | KEEP | Reusable. Needs data binding, not structural changes. |
| `Modal` | KEEP | Used for task creation. Clean open/close/confirm pattern. |
| `Toast` | KEEP | Auto-dismiss + manual close. Supports info/success/warning types. |
| `LoadingSkeleton` | KEEP | Used in `EvidenceExplorerPage`. |
| `EmptyState` | KEEP | Exists but verify it's used in all pages that need it. |
| `ErrorState` | KEEP | Exists but verify usage coverage. |

---

## Missing components (from COMPONENT_CATALOG.md)

| Expected | Action | Rationale |
|---|---|---|
| `Timeline` | CLARIFY | Decide whether to extract from inline JSX or document as intentionally simplified. |
| `OfflineBanner` | CONNECT | Build when offline detection is implemented. |
| `MobileNav` | CONNECT | Build when responsive breakpoints are added. |
| `ConfirmDialog` | CONSOLIDATE | `Modal` partially covers this. Either extend `Modal` with a confirm variant or build separately. |

---

## Summary

| Action | Count |
|---|---|
| KEEP | 30 |
| CONNECT | 5 |
| CLARIFY | 8 |
| CONSOLIDATE | 2 |
| REMOVE | 1 |
| **Total items assessed** | **46** |
