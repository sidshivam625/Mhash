# Data and API contract draft (for backend alignment)

**Status: proposal only.** Confirm endpoints, property names, nullability, enums and error conventions with backend owners. This is a conversation starter, not a claim that APIs already exist.

## Frontend needs

| Resource | Read needs | Write needs |
|---|---|---|
| Incidents | ID, title, hazard type, region, lifecycle, relevant timestamps, official sources | No general-user creation in current scope |
| Assets/entities | ID, name/type, location/geometry, incident relation | Normally maintained by backend/analysts |
| Evidence/claims | IDs, property/value/units, source/origin, original reference, observed/published/available/applicable times, quality flags | Field observation submission is separate from accepted evidence |
| Assessments | Status, score (with meaning), reasons, evaluation time, supporting evidence IDs, model/rule version | Normally produced by assessment engine; no direct client verdict changes |
| Sources | Producer/publisher, last collector contact, newest observation time, expected cadence, health flags | Admin/collector operations via protected endpoints only |
| Verification tasks | Task/incident/asset/property, requested evidence, priority, rationale, due time, assigned user, state | Assignment/status transitions only when role and ownership allow |
| Observation submissions | Submitted value/state, observed time, method, note/media reference, submitter, review status | Responder creates own submission for permitted task/asset |
| Followed incidents | User/incident association and preferences | Future authenticated follow/unfollow API; until then demo state only |

## Timestamp contract
- Use ISO 8601 timestamps with timezone offsets; prefer UTC in API transport.
- `observed_at`: when the physical condition was observed/measured.
- `published_at`: when producer released the record.
- `available_at`: when the platform could first use the record; essential to replay/causal evaluation.
- `valid_from` / `valid_to`: interval the claim or warning says it applies to; not automatic proof of correctness.
- Missing timestamps remain missing with a quality indicator; do not silently substitute current browser time.

## API client requirements
- One base URL configuration; no hardcoded localhost in feature components.
- Central response parsing, timeout/cancellation and error-to-UI mapping.
- Type-safe request/response definitions; runtime validation where the risk or schema volatility justifies it.
- Pagination and filtering designed at the service layer for large datasets.
- Never embed secrets in browser bundles. Public identifiers and URLs are not authorization tokens.
- Fail visibly when live API calls fail; do not silently display old mock records as current data.

## Suggested error envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The submitted observation is invalid.",
    "requestId": "server-generated-id",
    "fieldErrors": {"observedAt": "A timezone is required."}
  }
}
```

Backend may choose a different canonical format. The frontend should map backend errors into consistent user-friendly messages without exposing stack traces or secrets.
