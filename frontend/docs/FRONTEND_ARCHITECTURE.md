# Proposed frontend architecture

## Guiding approach
Use one single-page application with shared UI and three route/workspace areas. The visual design can change later because navigation, domain types, data access and design tokens are kept separate.

## Stack policy
1. Inspect the repo before choosing tools.
2. If there is no frontend yet: React + TypeScript + Vite is the default.
3. Use the styling approach already present in the repo; otherwise choose Tailwind or CSS Modules and document the choice.
4. Use one icon family, not emoji as the only navigation affordance.
5. Add routing and chart/map dependencies only if the MVP needs them. Begin with an illustrative map panel or SVG, labelled as mock, if real geospatial integration is not ready.
6. Do not add global state-management library by default. Start with local state and a shared incident context; add a store only if state complexity justifies it.

## Suggested folder structure

```text
frontend/
  AGENTS.md
  README.md
  package.json
  index.html
  src/
    app/
      App.tsx
      routes.tsx
      AppProviders.tsx
      access/
        DemoRoleContext.tsx
      layout/
        AppShell.tsx
        Sidebar.tsx
        TopBar.tsx
        MobileNav.tsx
    components/
      ui/
      evidence/
      timeline/
      status/
      tasks/
      feedback/
    features/
      public/
        pages/
        components/
      analyst/
        pages/
        components/
      responder/
        pages/
        components/
    services/
      apiClient.ts
      evidenceService.ts
      incidentService.ts
      assessmentService.ts
      taskService.ts
      observationService.ts
    mocks/
      incidents.ts
      evidence.ts
      assessments.ts
      tasks.ts
      sources.ts
    types/
      incident.ts
      evidence.ts
      assessment.ts
      task.ts
      observation.ts
    styles/
      tokens.css
      globals.css
    test/
  docs/
  references/
```

Adapt rather than force this tree if the repo already has a coherent structure.

## Routing concept
- `/public/incidents/:incidentId` — General user overview
- `/public/incidents/:incidentId/updates` — official updates and area status
- `/public/following` — followed-incident list (prototype state until backend persistence exists)
- `/analyst/incidents/:incidentId/overview`
- `/analyst/evidence`
- `/analyst/verification`
- `/analyst/replay`
- `/analyst/sources`
- `/responder/...` — same analyst destinations plus `/responder/tasks`, `/responder/observations/new`, `/responder/submissions`

Exact paths can change. Route layout should share the same page/component implementations for analyst capabilities used by responders, not fork copies of analyst screens.

## Data flow
Page -> feature hook/service -> typed API adapter -> backend or mock adapter -> typed response -> components.

Components should not make scattered raw `fetch()` calls. Keep endpoints and error mapping in one API client/service layer. Inject or select a mock implementation in development; do not use mock fallback silently when production APIs fail.

## Domain types (initial drafts)

```ts
export type EvidenceStatus =
  | 'supported' | 'ageing' | 'contested' | 'unknown'
  | 'delayed' | 'pending_review';

export interface EvidenceRecord {
  id: string;
  incidentId: string;
  entityId: string;
  featureId: string;
  sourceId: string;
  originId?: string;
  value: string | number | boolean | null;
  units?: string;
  observedAt?: string;
  publishedAt?: string;
  availableAt: string;
  validFrom?: string;
  validTo?: string;
  originalUrl?: string;
  flags: string[];
}

export interface Assessment {
  id: string;
  entityId: string;
  featureId: string;
  evaluatedAt: string;
  status: EvidenceStatus;
  score?: number;
  scoreMeaning?: string;
  reasons: string[];
  supportingEvidenceIds: string[];
  modelVersion?: string;
  ruleVersion?: string;
}
```

These are frontend integration drafts, not a declaration of final backend schema. Confirm them with backend owners before treating them as contracts. Never assume `score` means a calibrated probability unless the API explicitly supplies that meaning and calibration evidence.

## State ownership
- Local state: open drawer, local filters, form validation, expanded rows.
- Shared application state: selected incident and demo role.
- Server state: evidence, assessments, source health, tasks and submissions; use the app's established query/cache approach if one exists.
- URL state: selected incident and shareable filters where helpful.
- Followed-incidents state: mock/local-only until storage/API contract is agreed.

## API transition strategy
Start against mock service interfaces with stable TypeScript types. When backend APIs arrive, replace the implementation behind services, preserve UI-level types through mappers, add contract tests and remove demo-only assumptions from production mode.
