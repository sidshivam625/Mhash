# Role and navigation matrix

## Role inheritance

| Capability | General user | Analyst | First-hand responder |
|---|---:|---:|---:|
| Situation overview | Yes | Yes | Yes |
| Official updates / area status | Yes | Yes | Yes |
| Follow incident / watchlist preview | Yes | Optional | Optional |
| Analysis overview | No | Yes | Yes |
| Evidence explorer / detail drawer | Read-only simplified view | Yes | Yes |
| Verification queue | No | Yes | Yes |
| Replay / model evaluation | No | Yes | Yes |
| Source health / provenance | No | Yes | Yes |
| My field tasks | No | No | Yes |
| Submit observation | No | No | Yes |
| My submissions | No | No | Yes |
| Public report-submission flow | **No — deferred** | No | No (use responder observation flow instead) |

The first-hand responder role inherits all Analyst capabilities and adds field workflows. Treat this as the approved role rule until the product owner changes it.

## General user
Purpose: quickly understand the situation without needing analytical knowledge.
- Situation overview: selected incident, overview metrics, area status, latest official updates, evidence-age/coverage caveat, “Follow incident” action.
- Official updates & area status: searchable and filterable updates; source, issue/publish/validity times, geographic scope and original link when available.
- Followed incidents: show locally selected incidents in the prototype; clearly say the list is demo/local until persistence and notifications are implemented.
- No report submission UI for the current release.

## Analyst
Purpose: inspect how the evidence supports an assessment and manage unresolved evidence needs.
- Analysis overview: ageing evidence, conflicts, source delays, coverage gaps and task counts.
- Evidence explorer: filter by incident, asset, feature, source, time, status, origin group and quality.
- Evidence detail: claims side-by-side, time semantics, provenance, source record, reasons, assessment version and supporting evidence.
- Verification queue: task priority, missing property, affected decision, assignment and outcome.
- Replay & model evaluation: replay clock, event list, cutoff, baseline/model comparison, metrics and failures; only show data actually available in the selected mode.
- Source health / provenance: last successful collector contact distinct from latest observation time; show upstream silence and collector failure separately.

## First-hand responder
Includes all analyst screens above, plus:
- My Field Tasks: assigned task, priority, required asset/property, location, requested time window, reason, due time and task state.
- Submit Observation: assigned task/asset, observed property, value/state, observed time and timezone, method, optional note and media placeholder; validation and explicit inability-to-verify path.
- My Submissions: pending review, accepted, rejected or needs-more-information; show timestamps and reviewer feedback where available.
- Design mobile-first for use outdoors, intermittent connectivity and quick completion. Offline queue is a future feature unless explicitly built and tested.

## Permission note
This is a UI/workflow matrix, not an authorization implementation. API/database authorization must independently enforce access, ownership, assignment and permitted state transitions. Hiding a route or button is not security.
