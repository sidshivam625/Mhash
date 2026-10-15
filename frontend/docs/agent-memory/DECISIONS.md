# DECISIONS.md — Architecture & Technical Records

This document records technical and architectural decisions, their rationales, considered alternatives, confirmed agreements, and open questions.

---

## Architecture Decision Records (ADR)

### ADR-001: Scaffolding with React 19 + TypeScript + Vite
- **Date:** 2026-10-14
- **Decision:** Scaffolded modern React 19 with TypeScript and Vite within `frontend/`.
- **Rationale:** Optimal build performance, zero legacy bloat, clean HMR, and full TypeScript 5+ type safety.
- **Outcome:** Production build completes in ~4.5s producing a compact bundle (~394kB JS, ~10kB CSS).

### ADR-002: Vanilla CSS Custom Property Design Tokens (`tokens.css`)
- **Date:** 2026-10-14
- **Decision:** Implemented design tokens as CSS variables in `src/styles/tokens.css` with semantic status badges and responsive layout scales.
- **Rationale:** Meets the project requirement that provisional visual styling must be easily restylable in a single token file without rebuilding or rewriting component logic.

### ADR-003: Shared Component Architecture for Analyst & Responder Roles
- **Date:** 2026-10-14
- **Decision:** Responder workspace routes reuse the identical component and page implementations for all 5 Analyst screens, adding 3 field-specific workflows.
- **Rationale:** Prevents component drift, eliminates duplicated logic, and enforces the role inheritance rule from `ROLE_MATRIX.md`.

### ADR-004: Strict Temporal Decoupling (`observed_at`, `published_at`, `available_at`)
- **Date:** 2026-10-14
- **Decision:** Modeled timestamps strictly as separate fields across domain types, UI badges, timelines, and replay filters. In `ReplayEvaluationPage`, data is strictly filtered using `new Date(e.availableAt).getTime() <= cutoff`.
- **Rationale:** Prevents future data leakage in historical replay simulations and preserves causal audit trails.

### ADR-005: Dual Submissions Safeguard & Non-Auth Demo Banner
- **Date:** 2026-10-14
- **Decision:** Field responder observations are assigned `pending_review` by default and cannot be self-promoted to accepted evidence by the client. The demo role preview switcher includes a top security banner stating that client-side role switching is not backend authorization.
- **Rationale:** Follows the guidelines in `SECURITY_CHECKLIST.md` and `ROLE_MATRIX.md`.

### ADR-006: 3-Mode Theme Engine with System Media-Query Reactivity
- **Date:** 2026-10-14
- **Decision:** Implemented `Light`, `Dark`, and `System` (Auto) theme support in `ThemeContext.tsx`, listening to OS `prefers-color-scheme: dark` media query events. The top navigation bar exposes a 3-way segmented pill.
- **Rationale:** Analysts and responders require high-density dark command surfaces, while general public users require high-contrast light operational reading, with users able to defer to system-level OS preferences.

---

## Confirmed Agreements
1. Working branch is `priyali-clean`. No git branch switching, pushes, or PR merges.
2. Only files in `frontend/` were created or modified.
3. General users have zero report-submission capabilities in this release.
4. All mock data is visibly marked with `MOCK FIXTURE` / `DEMO` badges.

---

## Open Questions & Backend Alignment Needs
- [ ] Real backend auth format (Bearer token vs HttpOnly cookies).
- [ ] Real-time updates mechanism (WebSockets vs SSE for live telemetry and task assignments).
- [ ] Calibrated probability model definition (current mock scores are heuristic UI indices, not true probabilities).

---

## 2026-10-15 — Rebuilt on the real API

### ADR-007: Replace the mock-driven prototype with a client of the real API
The prototype's data model (statuses such as "supported", demo tasks, a role switcher) did not match the backend's
evidence model (claims, freshness states, review states, knowledge cutoffs). Keeping mocks beside real data would have
meant two sources of truth. The tokens and theme were kept; everything else now reads `../app` through one typed client.

### ADR-008: Roles follow the server, and public observations are allowed
The earlier rule "no public report submission" and "responders inherit all analyst screens" conflicted with the backend
(public channel exists; responders are refused analyst endpoints). The silence card's "add what you can see" and
location-first reporting also need public submission. Public observations are always `pending review`. Navigation now
mirrors the server's permissions. This changes the previously approved role matrix and was made deliberately.

### ADR-009: React Router and plain CSS files
Real URLs are needed for deep links and the share-card page `/c/:code`, so `react-router-dom` was added. Styling moved
from inline styles to CSS classes over the tokens: readable JSX, one place to restyle, and compatible with the server's
strict Content-Security-Policy.

### ADR-010: The device remembers little, and says so
Pinned places, the "last looked" time, drafts and a log of sent observations live in `localStorage`, per incident. The
server never receives pins. The app works (without remembering) when storage is unavailable.
