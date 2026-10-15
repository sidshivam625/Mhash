# Deliverable C — Interactive Element Inventory

> **Audit scope:** `D:\HACKATHON\MHASH\FeelFree\frontend` · Branch `priyali-clean`
> **Date:** 2026-10-15

## Classification key

| Category | Meaning |
|---|---|
| **WORKING — LOCAL** | Mutates in-memory state, persists for the session, resets on refresh |
| **WORKING — MOCK** | Calls mock service with simulated latency, returns typed fixture data |
| **INERT** | Visual element present but click/interaction has no observable effect |
| **PARTIAL** | Some behavior works, but not complete (e.g., filtering works but sort does not) |

---

## 1. Global Shell (TopBar, Sidebar, AppShell)

### TopBar (`app/layout/TopBar.tsx`)

| Element | Type | Classification | Notes |
|---|---|---|---|
| Incident selector dropdown | `<select>` | WORKING — LOCAL | Changes `selectedIncidentId` in `IncidentContext`. All pages re-render. |
| Theme: Light button | `<button>` | WORKING — LOCAL | Sets `mode='light'` via `ThemeContext.setMode()`. Persisted to `localStorage`. |
| Theme: Dark button | `<button>` | WORKING — LOCAL | Sets `mode='dark'`. |
| Theme: Auto button | `<button>` | WORKING — LOCAL | Sets `mode='system'`, resolves via `matchMedia`. |
| "MOCK FIXTURE" badge | `<span>` | Display only | Non-interactive status indicator. |
| "OPERATIONAL" pill | `<span>` | Display only | Static visual. Not computed from real system health. |
| Role avatar / label | `<div>` | Display only | Reflects `ROLE_CONFIGS[role]`. |

### Sidebar (`app/layout/Sidebar.tsx`)

| Element | Type | Classification | Notes |
|---|---|---|---|
| Role switcher: Public | `<button>` | WORKING — LOCAL | `setRole('public')`, resets view to `overview`. |
| Role switcher: Analyst | `<button>` | WORKING — LOCAL | `setRole('analyst')`, resets view to `overview`. |
| Role switcher: Responder | `<button>` | WORKING — LOCAL | `setRole('responder')`, resets view to `field-tasks`. |
| Navigation links (4–8 depending on role) | `<button>` × N | WORKING — LOCAL | Each calls `setCurrentView(id)`. Correct `aria-current` applied. |

---

## 2. Public Pages

### SituationOverviewPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Follow/Unfollow Incident button | `<button>` | WORKING — LOCAL | Toggles `IncidentContext.toggleFollowIncident()`. Toast confirms. |
| "Full Area Index" button | `<button>` | WORKING — LOCAL | Navigates to `areas` view. |
| "View All Records" button | `<button>` | WORKING — LOCAL | Navigates to `updates` view. |
| Critical update card 1 (Bridge B-04) | `<div onClick>` | WORKING — MOCK | Opens `EvidenceDetailDrawer` for `ev-bridge-04`. |
| Critical update card 2 (Route R-12) | `<div onClick>` | WORKING — MOCK | Opens drawer for `ev-road-01`. |
| Critical update card 3 (Shelter S-02) | `<div onClick>` | WORKING — MOCK | Opens drawer for `ev-shelter-02`. |
| Metric cards (×4) | `MetricCard` | INERT | Display static values ("04", "06", "02", "47"). Not clickable. Not computed. |
| Map (embedded `IllustrativeMapPanel`) | Component | See Map section below | |
| Timeline cards (×3) | `<div>` | Display only | Static content, not clickable. |

### OfficialUpdatesPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Search input | `<input>` | WORKING — LOCAL | Filters `sourceName`, `entityName`, `featureName` in-memory. |
| Status filter dropdown | `<select>` | WORKING — LOCAL | Filters evidence by status. |
| Source type filter dropdown | `<select>` | WORKING — LOCAL | Filters by `flags` content. |
| Evidence table rows | `<tr onClick>` | WORKING — MOCK | Each row opens `EvidenceDetailDrawer`. |

### AreaStatusPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Area cards | `<div onClick>` | WORKING — MOCK | Opens `EvidenceDetailDrawer` per entity. |
| Search input | `<input>` | WORKING — LOCAL | Filters cards by entity name. |

### FollowedIncidentsPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Unfollow button (per incident) | `<button>` | WORKING — LOCAL | Removes from `followedIncidentIds`. Toast confirms. |
| "View Situation" button | `<button>` | WORKING — LOCAL | Navigates to `overview`. |
| Push/SMS alert preferences | Text labels | INERT | Noted as "mock-only" — no toggle or form. |

---

## 3. Analyst Pages

### AnalysisOverviewPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Evidence claim list (sidebar) | `<div onClick>` × N | WORKING — MOCK | Sets `selectedClaim` state; highlights in panel. |
| "View Detail" / "Open Evidence" button | `<button>` | WORKING — MOCK | Calls `onOpenEvidence(id)` → opens drawer. |
| "Create Task" buttons | `<button>` | WORKING — LOCAL | Opens task creation modal. Task saved to in-memory `tasksDatabase`. |
| Navigate to Evidence Explorer | `<button>` | WORKING — LOCAL | `onNavigateView('evidence')`. |
| Navigate to Verification Queue | `<button>` | WORKING — LOCAL | `onNavigateView('tasks')`. |
| Navigate to Replay | `<button>` | WORKING — LOCAL | `onNavigateView('replay')`. |
| Map panel (embedded) | Component | See Map section | |
| Trust Index score (84/100) | Display | INERT | Static demo constant, not computed. |
| Heuristic indices (Freshness/Conflict) | Display | INERT | Static demo constants. |

### EvidenceExplorerPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Search input | `<input>` | WORKING — LOCAL | Filters by entity, source, feature, origin across mock data. |
| Status filter | `<select>` | WORKING — LOCAL | `supported`, `ageing`, `contested`, `delayed`. |
| Source type filter | `<select>` | WORKING — LOCAL | Filters by `flags` content. |
| "Historical Replay" button | `<button>` | WORKING — LOCAL | Navigates to `replay` view. |
| Evidence table rows | `<tr onClick>` | WORKING — MOCK | Opens `EvidenceDetailDrawer`. |
| Loading skeleton | `LoadingSkeleton` | WORKING — LOCAL | Displays during `simulateNetworkDelay`. |

### VerificationQueuePage

| Element | Type | Classification | Notes |
|---|---|---|---|
| "Create New Target" button | `<button>` | WORKING — LOCAL | Opens task creation modal in `App.tsx`. |
| Task cards | Display | WORKING — MOCK | Shows tasks from `taskService.getTasks()`. |
| "Mark Reviewed" action | `<button>` | WORKING — LOCAL | Updates task `status` to `'REVIEWED'` in `tasksDatabase`. |
| Filter by status | `<select>` | WORKING — LOCAL | Filters OPEN/REVIEWED/ASSIGNED. |
| Filter by priority | `<select>` | WORKING — LOCAL | Filters HIGH/MEDIUM/LOW. |

### ReplayEvaluationPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Replay time slider | `<input type="range">` | WORKING — LOCAL | Moves cutoff timestamp. Evidence list re-filters in real time. |
| Play/Pause button | `<button>` | WORKING — LOCAL | Starts/stops auto-advance of replay slider. |
| Step forward button | `<button>` | WORKING — LOCAL | Advances cutoff by one step. |
| Reset button | `<button>` | WORKING — LOCAL | Resets cutoff to earliest time. |
| Evidence cards (filtered by cutoff) | Display | WORKING — MOCK | Shows only records with `availableAt <= cutoffTime`. |
| "Replay Active" indicator | `<span>` | WORKING — LOCAL | Visible when replay is playing. |

### SourceHealthPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Source health cards | Display | WORKING — MOCK | Shows `sourceService.getSources()` data. |
| Status indicators (collector contact, observation age) | Display | WORKING — MOCK | Renders `lastContact`, `newestObservation`, `expectedCadence`. |

---

## 4. Responder Pages

### MyFieldTasksPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| "Start Observation" button (per task) | `<button>` | WORKING — LOCAL | Sets `activeObservationTask` and navigates to `submit` view. |
| "View Details" toggle | `<button>` | WORKING — LOCAL | Expands task details panel. |
| Filter by status | `<select>` | WORKING — LOCAL | Filters OPEN/ASSIGNED/REVIEWED. |
| Navigate to Evidence Explorer | `<button>` | WORKING — LOCAL | `onNavigateView('evidence')`. |

### SubmitObservationPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Asset / Entity field | `<input>` | WORKING — LOCAL | Pre-filled from `initialTask` if linked. |
| Property field | `<input>` | WORKING — LOCAL | Pre-filled from `initialTask`. |
| Value / Condition select | `<select>` | WORKING — LOCAL | Options include "Unable to verify" path. |
| Observed At datetime | `<input type="datetime-local">` | WORKING — LOCAL | Defaults to current time. |
| Method select | `<select>` | WORKING — LOCAL | "Direct visual inspection", "Instrument reading", etc. |
| Notes textarea | `<textarea>` | WORKING — LOCAL | Free text. |
| Confirmation checkbox | `<input type="checkbox">` | WORKING — LOCAL | Required for submission. |
| "Submit Observation" button | `<button>` | WORKING — LOCAL | Validates, calls `observationService.submitObservation()`, navigates to `submissions`. |
| "Save Draft" button | `<button>` | PARTIAL | Shows toast "saved locally" but no actual draft persistence beyond the current form state. |
| "Back to Tasks" button | `<button>` | WORKING — LOCAL | Navigates to `field-tasks`. |
| Media upload area | `<div>` | INERT | Drag-and-drop placeholder labelled "Prototype — no upload handler connected". |

### MySubmissionsPage

| Element | Type | Classification | Notes |
|---|---|---|---|
| Submission list | Display | WORKING — LOCAL | Shows entries from `observationService.getSubmissions()`. |
| Status badges (pending_review) | `StatusBadge` | WORKING — MOCK | Rendered from submission data. |
| Navigate to Submit | `<button>` | WORKING — LOCAL | `onNavigateView('submit')`. |

---

## 5. Map Panel (`IllustrativeMapPanel`)

| Element | Type | Classification | Notes |
|---|---|---|---|
| Terrain mode button | `<button>` | WORKING — LOCAL | Switches `mapMode` to `terrain`, MapLibre re-renders with OpenTopoMap tiles. |
| Satellite mode button | `<button>` | WORKING — LOCAL | Switches to Esri World Imagery tiles. |
| Surge Zone toggle | `<button>` | WORKING — LOCAL | Toggles inundation overlay on/off over active basemap. |
| Feature filter: All | `<button>` | WORKING — LOCAL | Shows all 6 mock features. |
| Feature filter: Shelters | `<button>` | WORKING — LOCAL | Filters to shelter type only. |
| Feature filter: Hazards | `<button>` | WORKING — LOCAL | Filters to hazard type only. |
| Feature filter: Roads | `<button>` | WORKING — LOCAL | Filters to road type only. |
| Renderer: MapLibre GIS | `<button>` | WORKING — LOCAL | Selects real MapLibre GL JS renderer. |
| Renderer: Vector (simulated) | `<button>` | WORKING — LOCAL | Selects `SimulatedMapCanvas` wireframe renderer. |
| Zoom In | `<button>` | WORKING — LOCAL | Increases zoom level. |
| Zoom Out | `<button>` | WORKING — LOCAL | Decreases zoom level. |
| Reset View | `<button>` | WORKING — LOCAL | Resets to default zoom. |
| Map View / Accessible Table toggle | `<button>` × 2 | WORKING — LOCAL | Switches between map canvas and accessible `<table>` fallback. |
| Dismiss fallback notice | `<button>` | WORKING — LOCAL | Clears `engineFallbackNotice` state. |
| Feature markers (on map) | MapLibre markers | WORKING — LOCAL | Clickable markers open evidence drawer. |
| Table rows (accessible fallback) | `<tr onClick>` | WORKING — LOCAL | Each row triggers `onSelectFeature`. |
| "Inspect Evidence" button (selected feature bar) | `<button>` | WORKING — LOCAL | Opens evidence drawer for focused feature. |

---

## 6. Overlays & Modals

### EvidenceDetailDrawer

| Element | Type | Classification | Notes |
|---|---|---|---|
| Close button (×) | `<button>` | WORKING — LOCAL | Sets `isDrawerOpen = false`. |
| "Mark Reviewed" / "Undo Review" button | `<button>` | WORKING — LOCAL | Toggles `reviewedEvidenceIds` array. Toast confirms. Analyst/Responder only. |
| "Create Verification Task" button | `<button>` | WORKING — LOCAL | Opens task creation modal pre-filled with evidence data. Analyst/Responder only. |

### Task Creation Modal

| Element | Type | Classification | Notes |
|---|---|---|---|
| Target Title input | `<input>` | WORKING — LOCAL | Pre-filled from evidence entity if linked. |
| Priority select | `<select>` | WORKING — LOCAL | HIGH/MEDIUM/LOW options. |
| Target Property input | `<input>` | WORKING — LOCAL | Pre-filled from evidence feature. |
| Evidence Gap textarea | `<textarea>` | WORKING — LOCAL | Pre-filled from evidence reason. |
| "Dispatch Target to Queue" button | `<button>` | WORKING — LOCAL | Calls `taskService.createTask()` — saves to in-memory `tasksDatabase`. Toast confirms. |
| Cancel / Close button | `<button>` | WORKING — LOCAL | Closes modal. |

### Toast

| Element | Type | Classification | Notes |
|---|---|---|---|
| Auto-dismiss | Timer | WORKING — LOCAL | Disappears after 3.8s or on close click. |
| Close (×) | `<button>` | WORKING — LOCAL | Manually dismisses. |

---

## Summary counts

| Category | Interactive Elements | Working | Inert | Partial |
|---|---|---|---|---|
| Global shell | 11 | 11 | 0 | 0 |
| Public pages | ~16 | 12 | 4 | 0 |
| Analyst pages | ~22 | 20 | 2 | 0 |
| Responder pages | ~14 | 12 | 1 | 1 |
| Map panel | 17 | 17 | 0 | 0 |
| Overlays & modals | 9 | 9 | 0 | 0 |
| **Total** | **~89** | **~81** | **~7** | **~1** |
