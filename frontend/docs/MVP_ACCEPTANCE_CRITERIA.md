# Frontend MVP acceptance criteria

## General
- [ ] App starts using documented command(s), without requiring a live backend.
- [ ] Three demo roles can be previewed without representing the switcher as real authentication.
- [ ] Design tokens and shared layout make later visual changes straightforward.
- [ ] Data is visibly labelled DEMO/MOCK until connected to a verified service.
- [ ] Main content adapts to desktop and mobile without horizontal page overflow.
- [ ] Keyboard focus, semantic labels, adequate contrast and accessible status text exist.
- [ ] Loading, empty, stale/offline, error and pending states are implemented where needed.

## General user
- [ ] Situation overview and official updates/area status are accessible.
- [ ] Follow incident toggles demo state and clarifies persistence/notification limitations.
- [ ] There is no public report-submission form or navigation.

## Analyst
- [ ] Overview, evidence explorer, verification queue, replay/evaluation and source health/provenance navigate and share selected incident context.
- [ ] Evidence detail shows source/origin, relevant timestamps, reasons and supporting records.
- [ ] Replay never displays an item before its simulated available time.
- [ ] Candidate model metrics are not invented; placeholders are marked as demo.

## First-hand responder
- [ ] All analyst capabilities are available via shared pages/components.
- [ ] My Field Tasks, Submit Observation and My Submissions are added.
- [ ] Observation form validates required fields and has an unable-to-verify path.
- [ ] Submission is marked pending review until backend/reviewer acceptance.

## Engineering checks
- [ ] Existing lint/type-check/test/build scripts are run; failures are documented.
- [ ] Basic browser walkthrough is performed for each role.
- [ ] No secrets appear in client code, environment variables shipped to the browser or test artifacts.
- [ ] No production backend or root-level files changed without permission.
- [ ] Known gaps and assumed API contracts are documented.
