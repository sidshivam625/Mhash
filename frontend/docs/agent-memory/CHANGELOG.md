# CHANGELOG.md — SIGNAL Frontend

All significant changes, milestones, and architectural updates will be documented in this log.

---

## [2026-10-15] — Milestone 3: Real Interactive GIS Integration with MapLibre GL JS (TASK-018)

### Added
- **MapLibre GL JS Engine (`src/components/evidence/map/MapLibreCanvas.tsx`):**
  - Integrated `maplibre-gl@^6.14.0` with full type safety and zero external API-token requirement.
  - Dynamically updates basemap style when theme toggles (`dark` via CARTO Dark Matter, `light` via CARTO Positron).
  - Basemap styles for Satellite (`Esri World Imagery`) and Topo/Terrain (`OpenTopoMap`) with attribution and OSM tile fallback.
  - Interactive DOM pin markers with severity coding, hover popups, click-to-select, and camera `flyTo`.
  - GeoJSON surge inundation polygon and Route R-12 arterial road corridor overlays.
  - Responsive layout handling via `ResizeObserver` and graceful offline/tile error fallback card with retry.
- **Engine Switching & Dual-Canvas Architecture:**
  - Preserved `SimulatedMapCanvas.tsx` as a decoupled vector wireframe renderer.
  - Added seamless engine toggle switch (`GIS (MapLibre)` vs `Vector Wireframe`) in `IllustrativeMapPanel.tsx`.
  - Preserved accessible tabular fallback with interactive feature inspection and coordinate display.
- **Geographic Data Model & Verification:**
  - Enhanced `MapTypes.ts` with real `[lng, lat]` coordinates around the Tohoku coastal disaster zone (~141.28°E, ~38.42°N).
  - Explicitly labeled synthetic placement badges (`isSyntheticLocation: true`) to avoid presenting simulation as real ground-truth observations.
  - Verified `npm run build` succeeds cleanly with zero errors (`dist/assets/index-*.js`).
  - Audited full end-to-end browser interactions across basemap toggles, layer filters, marker fly-to, theme switches, and role workspaces.

---

## [2026-10-14] — Milestone 2: Complete Frontend Redesign, 3-Mode Theme Engine & Browser Verification

### Added
- **3-Mode Theme Architecture (`src/app/context/ThemeContext.tsx`):**
  - Implemented responsive Light, Dark, and System (Auto) theme engine with OS `matchMedia('(prefers-color-scheme: dark)')` real-time listener.
  - Added 3-way segmented theme switcher pill to `TopBar.tsx` (Light, Dark, Auto) with visual indicator of active mode.
  - Synchronized `data-theme`, `data-theme-mode`, and `colorScheme` on `document.documentElement` for consistent rendering.
- **Geospatial & Map Enhancements (`src/components/evidence/IllustrativeMapPanel.tsx`):**
  - Added feature layer filtering for Shelters, Hazards, Roads, and All Features.
  - Explicitly identified synthetic illustrative telemetry and coordinates to prevent user confusion with live GIS sensors.
  - Enhanced Accessible Tabular Alternative with interactive row selection and keyboard navigation.
- **TypeScript & Build Integrity:**
  - Resolved all 15 TS6133 compilation errors across `TopBar.tsx`, `IllustrativeMapPanel.tsx`, `AnalysisOverviewPage.tsx`, `SituationOverviewPage.tsx`, and `MyFieldTasksPage.tsx`.
  - Wired `ArrowRight` icon into the Responder observation execution CTA button.
  - Validated clean production bundle output via `npm run build` (`✓ built in 4.51s`).
- **Browser Quality Assurance (`browser_subagent`):**
  - Verified Light, Dark, and Auto theme toggling across all three role workspaces.
  - Verified no public submission form exists in General User views.
  - Tested task observation flow in First-Hand Responder workspace.

---

## [2026-10-14] — Milestone 1: Implementation & Browser Verification of SIGNAL MVP

### Added
- **Core Architecture & Scaffolding:**
  - Initialized React 19 + TypeScript + Vite app in `frontend/`.
  - Created design token system in `src/styles/tokens.css` with semantic color variables, spacing scale, font tokens, and radii.
  - Implemented application frame in `src/app/layout/` (`AppShell`, `TopBar`, `Sidebar`, `SecurityNoticeBanner`).
- **Domain Modeling & Mock Services:**
  - Defined strict TypeScript types in `src/types/` for incidents, evidence records, tasks, observations, sources, and roles.
  - Built typed mock fixtures in `src/mocks/` incorporating realistic disaster scenario records.
  - Implemented injectable service layer in `src/services/` (`incidentService`, `evidenceService`, `taskService`, `observationService`, `sourceService`).
- **Workspaces & Views:**
  - **General User**: Situation Overview with metrics and illustrative map, Authoritative Updates register, Area Status breakdown, and Followed Incidents watchlist preview. Strictly NO public report-submission form or route.
  - **Analyst**: Analysis Overview & Evidence Landscape, Claim Explorer with multi-criteria filtering, Verification Queue with task creation workflow, Historical Replay with temporal gating (`available_at`), and Source Registry separating collector health from observation freshness.
  - **First-Hand Responder**: Inherited all Analyst pages with shared components, plus My Field Tasks, Submit Field Observation form (with validation, "unable to verify" selection, and confirmation checkbox), and My Submissions review tracker.
- **Evidence Detail Drawer (`EvidenceDetailDrawer.tsx`):**
  - Explains the "Why?" behind assessments, displays timestamp provenance (`observed_at`, `published_at`, `available_at`), origin ID, heuristic confidence indices, and next recommended actions.
- **Verification & Testing:**
  - Verified production build: `npm run build` completed with zero TypeScript errors or warnings.
  - Executed automated browser walkthrough (`browser_subagent`): Verified view transitions, interactive role preview switcher, drawer inspection, replay slider, and observation submission flow.

## [2026-10-15] — Rebuilt on the real API
- Removed mock services/fixtures, the demo role switcher and the prototype pages; kept design tokens and the theme.
- Added `src/api` (typed client), `src/state`, `src/hooks`, `src/lib` (tested pure logic), shared UI, role-aware navigation and routes.
- Added the public "For you" feature set, share-card landing page, and responder/analyst screens backed by the API.
- Replaced external Google Fonts with the system font stack (the server's CSP blocks external fonts).
