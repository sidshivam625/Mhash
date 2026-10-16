# Deliverable B — Route & Page Inventory

> **Audit scope:** `D:\HACKATHON\MHASH\FeelFree\frontend` · Branch `priyali-clean`
> **Date:** 2026-10-15

## Navigation architecture

**Implementation:** Client-state routing via `DemoRoleContext.tsx` (`role` + `currentView`) rendered through `App.tsx` → `renderView()` switch statement.

**Documented but not implemented:** `FRONTEND_ARCHITECTURE.md` specifies path-based routing with `react-router` (e.g., `/analyst/evidence`, `/responder/tasks`). Current implementation uses no URL router.

> [!NOTE]
> There are no shareable or bookmarkable URLs. Browser back/forward buttons do not navigate between views. All navigation resets on page refresh.

---

## Route → Page mapping

### Public role (4 views)

| View ID | Page Component | Source File | Sidebar Label | Default |
|---|---|---|---|---|
| `overview` | `SituationOverviewPage` | `features/public/SituationOverviewPage.tsx` | Situation Overview | ✅ |
| `updates` | `OfficialUpdatesPage` | `features/public/OfficialUpdatesPage.tsx` | Official Updates | |
| `areas` | `AreaStatusPage` | `features/public/AreaStatusPage.tsx` | Area Status | |
| `following` | `FollowedIncidentsPage` | `features/public/FollowedIncidentsPage.tsx` | Followed Incidents | |

### Analyst role (5 views)

| View ID | Page Component | Source File | Sidebar Label | Default |
|---|---|---|---|---|
| `overview` | `AnalysisOverviewPage` | `features/analyst/AnalysisOverviewPage.tsx` | Analysis Overview | ✅ |
| `evidence` | `EvidenceExplorerPage` | `features/analyst/EvidenceExplorerPage.tsx` | Evidence Explorer | |
| `tasks` | `VerificationQueuePage` | `features/analyst/VerificationQueuePage.tsx` | Verification Queue | |
| `replay` | `ReplayEvaluationPage` | `features/analyst/ReplayEvaluationPage.tsx` | Replay & Evaluation | |
| `sources` | `SourceHealthPage` | `features/analyst/SourceHealthPage.tsx` | Source Ingestion | |

### Responder role (8 views — inherits all analyst views + 3)

| View ID | Page Component | Source File | Sidebar Label | Default |
|---|---|---|---|---|
| `overview` | `AnalysisOverviewPage` | Same analyst component | Analysis Overview | |
| `evidence` | `EvidenceExplorerPage` | Same analyst component | Evidence Explorer | |
| `tasks` | `VerificationQueuePage` | Same analyst component | Verification Queue | |
| `replay` | `ReplayEvaluationPage` | Same analyst component | Replay & Evaluation | |
| `sources` | `SourceHealthPage` | Same analyst component | Source Ingestion | |
| `field-tasks` | `MyFieldTasksPage` | `features/responder/MyFieldTasksPage.tsx` | My Field Tasks | ✅ |
| `submit` | `SubmitObservationPage` | `features/responder/SubmitObservationPage.tsx` | Submit Observation | |
| `submissions` | `MySubmissionsPage` | `features/responder/MySubmissionsPage.tsx` | My Submissions | |

---

## Shared cross-cutting components

| Component | Source | Scope | Trigger |
|---|---|---|---|
| `AppShell` | `app/layout/AppShell.tsx` | All roles | Always rendered |
| `TopBar` | `app/layout/TopBar.tsx` | All roles | Always rendered |
| `Sidebar` | `app/layout/Sidebar.tsx` | All roles | Always rendered |
| `SecurityNoticeBanner` | `app/layout/SecurityNoticeBanner.tsx` | All roles | Always rendered (top of AppShell) |
| `EvidenceDetailDrawer` | `components/evidence/EvidenceDetailDrawer.tsx` | All roles | Opened by `handleOpenEvidence()` |
| `Modal` (Task Creation) | `components/ui/Modal.tsx` | Analyst, Responder | Opened by `handleOpenCreateTaskModal()` |
| `Toast` | `components/ui/Toast.tsx` | All roles | Triggered by `showToast()` |
| `IllustrativeMapPanel` | `components/evidence/IllustrativeMapPanel.tsx` | All roles (via pages) | Embedded in overview pages |

---

## Page totals

| Metric | Count |
|---|---|
| Unique page components | **12** |
| Unique view IDs (across all roles) | **11** |
| Total rendered views (role × view) | **17** (4 + 5 + 8) |
| Shared overlay/drawer/modal components | **3** |
| Layout components | **4** |

---

## Gap: documented vs implemented routes

| Documented route (FRONTEND_ARCHITECTURE.md) | Implemented? |
|---|---|
| `/public/incidents/:incidentId` | ❌ No URL router — state only |
| `/public/incidents/:incidentId/updates` | ❌ Same |
| `/public/following` | ❌ Same |
| `/analyst/incidents/:incidentId/overview` | ❌ Same |
| `/analyst/evidence` | ❌ Same |
| `/analyst/verification` | ❌ Same |
| `/analyst/replay` | ❌ Same |
| `/analyst/sources` | ❌ Same |
| `/responder/tasks` | ❌ Same |
| `/responder/observations/new` | ❌ Same |
| `/responder/submissions` | ❌ Same |

> [!IMPORTANT]
> All documented routes are functionally reachable through sidebar navigation, but none are implemented as URL paths. This is a known architectural gap documented here for the design phase.
