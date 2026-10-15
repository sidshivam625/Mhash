# Component catalogue and rationale

Components should be created when they establish reusable behaviour or visual consistency, not simply to split every line of JSX. Prefer a shared set of primitives and feature-specific composition.

| Component | Purpose | Why it exists / design guidance |
|---|---|---|
| `AppShell` | Shared page frame | Gives all workspaces consistent responsive layout, app identity and error boundary. |
| `RolePreviewSwitcher` | Switch demo experience | Speeds review of role pages before real auth exists; visibly label “Demo role” and isolate it from authorization logic. |
| `Sidebar` / `MobileNav` | Role-specific navigation | Displays only the links needed by the active preview role and supports keyboard/touch. |
| `TopBar` | Incident context, search, user/menu | Keeps incident/time context discoverable; avoid overloading it with every action. |
| `IncidentSelector` | Select the current incident | All incident-dependent pages should share one selected-incident state. |
| `StatusBadge` | Show evidence states | Use text + icon + colour; distinguish current/supportable, ageing, contested, unknown, delayed and pending review. Avoid implying guarantees. |
| `MetricCard` | Summarise counts | Good for overview, but metrics must have names, definitions and data timestamps. Don't display invented live counts as real. |
| `EvidenceCard` | Summarise one evidence record | Shows source, type, observation/publication/availability time, location scope and quality flags. |
| `EvidenceTable` | Sort/filter tabular evidence | Use stable IDs, visible empty states, responsive fallback and accessible labels. |
| `EvidenceDetailDrawer` | Explain a selected claim | Central “why?” surface: original evidence, provenance, timeline, assessment reasons and what would change the assessment. |
| `Timeline` | Order reports and lifecycle changes | Visually separate observed, published, received/available and applicable/expiry times. |
| `FilterBar` | Filter lists | Keep common filters visible; reflect applied filters and allow reset. |
| `VerificationTaskCard` | Explain a verification request | Include what to verify, where/when, why, priority, assignment and task state. |
| `ObservationForm` | Record responder observation | Validate required asset/property/value/method/time; permit unable-to-verify; never mark as accepted evidence by client assertion alone. |
| `SubmissionStatus` | Show review outcome | Helps responders understand whether the entry is still pending, accepted or needs correction. |
| `ReplayControls` | Advance historical scenario | Controlled clock; events appear according to available time, not just observation time. Mark replay mode. |
| `ModelComparisonPanel` | Compare candidate and baseline | Distinguish measured evaluation results from placeholder values; show dataset/split/metric definitions. |
| `SourceHealthPanel` | Show update health | Collector request success and newest observation age are separate statuses. |
| `LoadingSkeleton`, `EmptyState`, `ErrorState`, `OfflineBanner` | Explain non-success states | Prevent blank panels from being mistaken for “no problem”. |
| `ConfirmDialog` / `Toast` | Confirm actions and provide feedback | Confirm consequential actions and communicate failure as well as success. |

## Data-state standard
Every data panel should handle: loading, loaded, empty, stale, offline, permission denied, validation error and server error where applicable. Avoid one generic “No data” state for all failures.

## Data-display standard
- Show timezone explicitly when ambiguity matters.
- Distinguish `observed_at`, `published_at`, `available_at`, `valid_from` and `valid_to` when relevant.
- Show the original source and source record reference where possible.
- State that a conflict means incompatible comparable claims, not proof of attack or dishonesty.
- Prefer “needs reconfirmation” when a condition change only makes earlier evidence potentially stale.
