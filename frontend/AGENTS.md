# Frontend Workspace Rules — SIGNAL

These rules apply to the `frontend/` directory and everything under it.

## Project context
- This is the frontend for SIGNAL, a Disaster Information Trust System.
- It helps users understand the status of disaster-related evidence: what was reported, where and when, which source produced it, whether it is ageing or contested, and what needs verification.
- This is an evidence-assessment product, not a claim that the app itself predicts disasters with certainty.

## Non-negotiable role rules
- General user: Situation Overview, Official Updates & Area Status, and Followed Incidents. Do NOT implement public report submission in the current scope; that is deferred future work.
- Analyst: Analysis Overview, Evidence Explorer, Verification Queue, Replay & Model Evaluation, and Source Health / Provenance.
- First-Hand Responder: all Analyst capabilities PLUS My Field Tasks, Submit Observation, and My Submissions.
- A UI role switcher is only a development/demo aid. It is not real authentication or authorization. Never describe frontend route guards as a security boundary.

## Development rules
- Inspect the existing repository and this documentation before coding. Preserve existing conventions and do not modify backend/model folders.
- Only create or modify files inside `frontend/`, unless the user explicitly approves otherwise.
- Prefer React + TypeScript + Vite if no frontend app already exists. Reuse an existing stack if one is already configured; do not replace it just to match a preference.
- Build in small increments. First report the plan and proposed file structure; then implement a runnable app; then verify it.
- Keep pages, reusable components, data types, service/API client, and mock data separate.
- Use typed API interfaces and a mock-data adapter so backend integration can replace mocks without rewriting UI components.
- Do not invent live data, live notifications, real map feeds, successful uploads, or backend capabilities. Label all demo data and simulated actions clearly.
- Keep design tokens centralised. Visual styling is provisional and should be easy to change later.
- Make layout responsive, keyboard-accessible, and readable; never rely on colour alone to communicate status.
- Include loading, empty, stale/offline, error, pending-review, and success states where relevant.
- Do not put secrets, service-role keys, private API keys, or backend credentials in frontend code or `VITE_*` variables. Anything shipped to a browser is public.
- Do not implement client-side permissions as a substitute for backend authorization. Never assume a hidden button protects an endpoint.
- Avoid dangerous HTML injection. Treat observations, source text, and user-provided content as untrusted.
- Never make destructive changes, install new dependencies, or refactor unrelated code without explaining why. Ask before breaking or changing existing contracts.
- Do not silently change the approved role matrix or introduce public report submission.

## Verification requirements
- Run the relevant lint, type-check, test, and build commands that the repository actually defines.
- Use browser preview to inspect each role at desktop and narrow/mobile widths when available.
- Test navigation, role preview, keyboard focus, forms, error/empty/loading states, and no-report-form public experience.
- Summarise files changed, commands run, results, known gaps, and any backend contracts still needed.
