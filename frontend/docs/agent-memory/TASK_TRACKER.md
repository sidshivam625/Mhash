# TASK_TRACKER — SIGNAL frontend

**Last updated:** 2026-10-15

## Done
Typed API client · contexts and hooks · shell, navigation, routing · UI primitives · For you (all panels) · situation,
sources, areas, following · analysis, evidence, review, replay, sources, imports · field tasks, submit, submissions ·
share-card landing page · 29 unit tests · docs.

<<<<<<< HEAD
## Next
1. Exercise voice and screenshot checking in a browser once a Google project is connected (`docs/gcp-setup.md`).
2. Component tests for `ObservationForm` and `MyPlacesPanel`.
3. Real map tiles behind the schematic map (keep the text alternative).
4. Offline queue for responders beyond manual "save on device" (service worker).
5. Backend: an endpoint to create field verification tasks, then restore the analyst "dispatch task" action.
=======
## Task List

| Task ID | Title | Priority | Status | Dependencies | Verification Criteria |
|---|---|---|---|---|---|
| **TASK-001** | Persistent Agent Memory Setup | P0 | Verified | None | 5 markdown docs in `frontend/docs/agent-memory/` |
| **TASK-002** | Scaffolding Vite + React + TS | P0 | Verified | TASK-001 | `npm install` completes, `npm run build` succeeds |
| **TASK-003** | Core Design Tokens & AppShell | P0 | Verified | TASK-002 | `tokens.css`, `AppShell`, `TopBar`, `Sidebar` responsive |
| **TASK-004** | Demo Role Switcher & Context | P0 | Verified | TASK-003 | Switcher operational with visible non-auth disclaimer banner |
| **TASK-005** | Typed Mock Services & Data | P0 | Verified | TASK-002 | Incidents, Evidence, Tasks, Sources with ISO timestamps |
| **TASK-006** | General User Workspace | P1 | Verified | TASK-004, TASK-005 | Overview, Updates, Area Status, Watchlist; zero report submission |
| **TASK-007** | Analyst Workspace & Drawer | P1 | Verified | TASK-004, TASK-005 | Evidence Explorer, Detail Drawer with timestamps, Queue, Replay, Sources |
| **TASK-008** | Responder Workspace & Forms | P1 | Verified | TASK-007 | My Field Tasks, Submit Observation form (with validation), My Submissions |
| **TASK-009** | Replay Time-Gating Logic | P1 | Verified | TASK-007 | Records strictly hidden if `available_at > replayTime` |
| **TASK-010** | Accessibility & Responsiveness | P2 | Verified | TASK-006-008 | Semantic HTML, status badges with icons, non-color-only indicators |
| **TASK-011** | Build Verification & Browser QA | P0 | Verified | TASK-001-010 | `npm run build` zero errors; full browser walkthrough across all 3 roles |
| **TASK-015** | Light / Dark / System Theme Engine | P0 | Verified | TASK-003 | `ThemeContext.tsx` with Light/Dark/Auto modes, TopBar 3-way toggle |
| **TASK-016** | Map Feature Layering & TypeScript Cleanup | P0 | Verified | TASK-007, TASK-015 | Active layer filtering (Shelters/Hazards/Roads); resolved all 15 TS6133 errors |
| **TASK-017** | Visual Refinement Pass 1: Analyst Overview | P0 | Verified | TASK-016 | Map-first layout, decoupled SimulatedMapCanvas, unified status strip, restrained styling |
| **TASK-018** | MapLibre GL JS GIS Integration | P0 | Verified | TASK-017 | Interactive GIS basemaps (CARTO Dark/Positron, Esri Satellite, OpenTopoMap), vector fallback toggle, realistic coordinates, zero token dependency, build passes |

---

## Next Recommended Tasks (Future Phases)
1. **TASK-012**: Connect live REST / WebSocket API endpoints to replace `src/services/` mock adapters once backend contracts are deployed.
2. **TASK-013**: Integrate interactive Leaflet / Mapbox GIS tiles into `IllustrativeMapPanel` while preserving the accessible tabular alternative.
3. **TASK-014**: Implement offline IndexedDB queue and background sync for First-Hand Responder field observations in low-connectivity areas.
>>>>>>> origin/priyali-clean
