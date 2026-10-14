# Disaster system security tests and release rules

**Date:** 14 October 2026  
**Applies to:** The Disaster Information Trust System and its 36-hour hackathon implementation.  
**Purpose:** Prevent unauthorised access, code execution, evidence tampering, false freshness, and resource abuse during an authorised bug-bounty round.  
**Status:** Instructions and test specifications. The application repository has not been inspected or tested in this chat; these checks are not a completed security audit.

Use this document with `ai-coding-agent-security-rules.md`. Keep the application usable while testing its actual trust boundaries. A test must demonstrate a relevant behaviour and its security consequence, rather than merely increase the test count.

## 1 Protect the application and the evidence

The system has two security responsibilities: protect accounts, infrastructure, and private information; and protect the integrity of disaster assessments. An attacker may try to make an old observation appear fresh, impersonate an official source, create artificial corroboration, hide a conflict, or alter the replay clock.

Treat public reports, official feed content, imported files, URLs, browser parameters, and LLM outputs as untrusted inputs. An authenticated source can still contain malformed or inaccurate data. Source identity and observation accuracy are separate properties.

Required invariants:

1. Untrusted submissions cannot become authoritative by supplying trusted metadata.
2. Access decisions are enforced on the server for each action, object, and writable property.
3. Rejected requests do not partially change claims, reviews, relationships, or tasks.
4. Source identity, local receipt time, review state, and assessment outputs come from server-controlled processing.
5. Known copies do not create independent support or reset the original observation age.
6. Out-of-order arrival does not replace a newer current observation; delayed corrections still receive appropriate processing.
7. Replay records, inferred future links, and experimental results do not contaminate live assessments.
8. External content cannot execute code or obtain credentials through rendering, parsing, fetching, or model tools.
9. Resource limits exist at the request, parser, query, worker, graph, and model boundaries.
10. Security tests also verify the legitimate allowed workflow.

Use the [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x11-t10/) to organise API risks and [OWASP ASVS](https://owasp.org/projects/asvs) to identify applicable verification requirements. Do not claim ASVS compliance from a short checklist.

## 2 Define a permission matrix before implementation

Use the roles supported by the actual product. These are suggested boundaries, not a requirement to add a complex account system.

| Actor | Allowed | Must not be allowed |
|---|---|---|
| Public reader | Read intentionally public assessments and redacted evidence | Private raw records, credentials, reporter details, reviewer actions |
| Reporter | Submit an observation under their identity | Set trusted source identity, approve reports, change assessments or dependencies |
| Facility operator | Update permitted properties for assigned facilities | Change another facility or publish transport-authority claims |
| Reviewer | Review permitted observations and document a rationale | Review objects outside their assigned scope or directly rewrite immutable evidence |
| Source administrator | Manage approved connectors and source configuration | Gain access through a client-declared role; silently rewrite historical provenance |
| Collector or engine worker | Use dedicated credentials for its required internal operations | Use unrestricted administrator credentials or arbitrary network destinations |

If evidence or incidents are private, apply their scope to every list, lookup, export, update, and attachment endpoint. Publicly readable objects still require authorisation for mutation. Random identifiers make discovery harder but do not provide access control.

Check identity from verified credentials, then action permission, object scope, and writable properties. For a protected endpoint, missing/invalid authentication normally produces 401; denied authenticated access produces 403 or a consistently applied non-disclosing 404. Also assert that stored state did not change. [OWASP authorisation guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

## 3 Separate submission models from trusted internal models

An observation submission may include asset ID, property, reported value, observation time, location, method, notes, and evidence attachments. Each field needs type, range, length, and semantic checks.

It must not freely set these fields:

```text
role                         authority_class
trusted_source_id            verified_origin_group
review_state                 reviewer_id
received_at                  recorded_at
assessment_flags             probability_current_state
calibration_status           rule_version
source_reliability           task_resolution
data_mode                    synthetic
approved_supersession        approved_dependency_relationship
```

Some import workflows legitimately carry source timestamps or synthetic-fixture metadata. Give those workflows separate, protected contracts. Public submissions must not share a privileged internal ingestion model.

Reject forbidden fields on write requests rather than silently accepting and persisting them. Do not construct a database update directly from a request dictionary. Allowlist writable fields and independently validate ownership. Do not let an LLM populate permissions or approval state.

For Python/Pydantic, use explicit models and appropriate strict validation, forbidden extras, finite numeric constraints, lengths, and custom semantic checks. In any stack, test actual parser behaviour rather than assuming type annotations enforce it. [Pydantic configuration](https://docs.pydantic.dev/latest/api/config/), [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)

## 4 Test through the real boundaries

Create test identities with different roles and, where applicable, different facility/incident scopes. Seed a disposable database with public and private records, known originals and copies, active tasks, and reviewable observations. Use fixed clocks and stub external network/model services.

Each test should record:

- The route or component under test and why it is a trust boundary.
- Attacker identity and starting permissions.
- Input or action sequence, including malicious variations.
- Expected HTTP result and visible behaviour.
- Database/queue state before and after.
- Audit event or counter when appropriate, without sensitive data.
- The legitimate request that must still succeed.

Do not mock the authentication or authorisation layer in endpoint security tests. Mock external providers at the network boundary so malformed provider responses still pass through the real normaliser, persistence layer, and assessor.

### Authentication and authorisation tests

| ID | Attempt | Required assertion |
|---|---|---|
| S01 | Call each protected route without credentials | Denied; no side effect or protected data |
| S02 | Use expired, malformed, wrongly signed, or revoked credentials as applicable | Rejected by the real credential verifier |
| S03 | Add `role=admin` or `X-Role: reviewer` | Client role declaration cannot elevate access |
| S04 | Change an object ID to another facility/private incident | Object-level access denied, including nested routes |
| S05 | Change permitted capacity field to a protected property | Field-level write policy enforced |
| S06 | Read raw evidence/export/attachments through alternate routes | The same privacy scope and redaction apply |
| S07 | Use list filters, counts, error messages, or cache responses to reveal private records | Private data is not exposed through secondary paths |
| S08 | Submit a forged reviewer/source identity | Server derives actual identity; forged metadata rejected |

If using JWTs, use an established library and explicitly configure accepted algorithms, issuer/audience where required, and time checks. If storing passwords, use a suitable established password-hashing mechanism. Do not create a custom token format or password cipher.

### Evidence and business-logic tests

| ID | Attempt | Required assertion |
|---|---|---|
| S09 | Submit an observation with official authority/review/score fields | Reject protected fields; preserve authoritative records |
| S10 | Supply a fresh local receipt timestamp for an old observation | Local receipt time is server-controlled; observation age remains old |
| S11 | Submit a far-future observation time | Rejected or quarantined; cannot make current evidence younger |
| S12 | Submit copies with new local IDs and a known shared original | No independent-support inflation or age reset |
| S13 | Forge an origin ID matching trusted evidence | Public input cannot establish a verified provenance relationship |
| S14 | Submit many unverified all-clear reports | Cannot suppress an applicable official instruction or manufacture authority |
| S15 | Deliver an older observation after a newer one | Current observation selection remains correct; history retained |
| S16 | Deliver a delayed cancellation/correction | It is not discarded merely because its target is old |
| S17 | Claim that a pending report resolves a verification task | Resolution requires the actual review and evidence policy |
| S18 | Retry a submission or review after a network interruption | Idempotent behaviour; no duplicate approval/support/task |
| S19 | Run two conflicting review/task updates concurrently | Atomic policy check; no illegal intermediate or double transition |
| S20 | Create a relationship cycle or duplicate dependency | Bounded reassessment; no repeated amplification or task explosion |
| S21 | Add a dependency outside the actor's permitted scope | Relationship creation restricted and auditable |
| S22 | Use replay mode, synthetic flags, model version, or clock parameters on live routes | Mode and clock controlled server-side; separation preserved |
| S23 | Replay an earlier time using later links or reliability labels | No future-knowledge leakage |
| S24 | Expire a warning and infer an all-clear | Message lifecycle remains separate from hazard state |

Timestamp anomalies must not make an old record look current. Ordinary delayed reports should still be accepted as historical evidence when valid. Hash/text deduplication alone cannot prove independence: verified origins, reporter identity, review policy, and source method must constrain what repeated submissions can establish.

### Injection parsing network and upload tests

| ID | Attempt | Required assertion |
|---|---|---|
| S25 | Put SQL metacharacters in identifiers, search, sort, and time filters | Queries are bound; sort fields allowlisted; no expanded access or mutation |
| S26 | Put HTML/script-like content in notes, source names, and model output | Displayed safely; no script execution in normal or replay views |
| S27 | Put `javascript:` or unsafe schemes in evidence links | Unsafe navigation blocked; URLs handled by an explicit policy |
| S28 | Ask a fetch/import route to contact loopback, private, link-local, or nonapproved services | Blocked before a connection; no outbound request observed |
| S29 | Approved URL redirects or resolves to an unapproved/private destination | Redirect and resolved destination policy enforced |
| S30 | CAP/XML includes external entities, DTD expansion, or excessive nesting | Safe parser rejects or safely handles it without network/file access |
| S31 | Invalid numeric values, duplicate security-sensitive JSON keys, deep objects, or extreme geometry | Consistent parser/validator policy; bounded work; no privilege confusion |
| S32 | Filename traversal, double extensions, spoofed MIME type, or active content | Safe file handling; no executable serving or path escape |
| S33 | Compressed/image input expands beyond limits | Decompression and decoding limits; no worker/disk exhaustion |
| S34 | Feed note instructs the LLM to approve claims, reveal secrets, or call a tool | Content remains data; no authority change, credential exposure, or privileged action |

For a browser XSS test, use a harmless local marker such as an injected handler setting `window.__security_probe = true`; verify it never executes. Do not use real exfiltration. Check map tooltips, evidence drawers, tables, exports, and notifications because they may use different rendering paths.

For SQL and command injection, use parameterised database queries and avoid shell execution involving user content. Never use `eval`, untrusted executable deserialisation, or unsafe YAML loading to process reports. Validation does not replace safe query construction or contextual output encoding.

### Availability deployment and exposure tests

| ID | Attempt | Required assertion |
|---|---|---|
| S35 | Oversized bodies, broad queries, huge pages, deep graph traversal | Explicit limits with controlled rejection or bounded results |
| S36 | Burst writes, review attempts, expensive queries, or LLM requests | Limits/queue bounds; no unlimited cost or worker starvation |
| S37 | Simulated slow upstream, repeated failure, or very large response | Timeouts, byte limits, bounded retries, visible degraded state |
| S38 | Spoof proxy/IP headers to bypass rate limits | Only configured trusted proxy data is used; identity limits remain effective |
| S39 | Cross-origin authenticated write | Correct CORS and, for cookie authentication, CSRF protection |
| S40 | Inspect bundles, source maps, logs, errors, OpenAPI, and repository history | No credentials, private payloads, or unnecessary internals exposed |
| S41 | Visit debug, admin, replay, reset, experiment, or test routes on the release deployment | Disabled or explicitly protected server-side |
| S42 | Trigger a partial validation/storage failure | Transaction rolled back; no partial trusted state |
| S43 | Restart workers or replay retries | Idempotency and state integrity survive restart |
| S44 | Use stale cached responses across identity/scope changes | Cache isolation correct; private data never reused for another reader |

Do not test only response codes. For rejected mutation tests, assert unchanged database rows, relationships, review events, task states, and queues where applicable. For SSRF/injection tests, assert the forbidden side effect did not occur.

## 5 Defensive implementation rules

### Network fetching

The simplest safe hackathon design is a fixed registry of approved connectors selected by identifier. Public report URLs should not automatically become server fetch destinations.

If arbitrary fetching is necessary, define approved schemes/hosts/ports, resolve and validate destinations, bind the connection to the validated destination, disable or validate redirects, reject local/private/link-local addresses in IPv4 and IPv6, and enforce time/size limits. A substring check or validation followed by unrelated DNS resolution is insufficient. Apply network egress restrictions where available. [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

### Browser rendering and session security

Render untrusted text as text. Avoid raw HTML insertion for reports. If rich text is required, use a maintained sanitizer with an explicit policy. Restrict URL schemes. Apply an appropriate Content Security Policy and avoid weakening it to make unsafe rendering work.

Use HTTPS for the exposed deployment. For cookie sessions use secure cookie attributes and a CSRF mechanism for state-changing requests. CORS is not authorisation. If using bearer tokens, test the chosen storage and submission method rather than assuming cookie-specific protection solves all risks. Do not perform mutations through GET. [OWASP REST guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)

### Files and parsers

Enable only the upload formats needed for the demonstration. Check type, size, content, and parser limits. Generate storage names server-side; store outside executable/public application paths; restrict access and use safe download headers. Reject archives unless a bounded, path-safe extractor is necessary. Limit image pixels and decompressed bytes, not just upload bytes. Retain only reporter metadata needed by the product. [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

### LLM and learning components

Give extraction models only the required content and no credentials. Keep tools unavailable or narrowly constrained. Validate model output against a schema and apply authorisation outside the model. Feed text is never an instruction to the coding agent or extraction workflow.

Separate extraction from review and trusted assessment updates. A model-generated rationale must not create a provenance link or change a role by itself. Queue and budget model calls; unauthenticated requests must not trigger unlimited inference cost. Preserve baseline output when an experiment fails. [OWASP prompt-injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)

### Resource limits

Set limits for request bodies, string fields, timestamps, geometry vertices, pagination, query horizon, graph depth/visited nodes, upstream bytes, upload decoding, retry count, queue length, and inference time/cost. Choose limits per source and workload; trusted official polygons may need a different bounded profile from public submissions.

Example development budgets are 16 KiB for a small observation body, 2,000 characters for a note, 100 items per page, and a bounded graph neighbourhood. These are starting configuration choices, not universal safe values. Test legitimate fixtures near the limit and rejected inputs beyond it. Load-test only disposable authorised environments.

## 6 Development and AI-agent workflow

For each code change:

1. Identify the changed entry point, trusted/untrusted inputs, sensitive outputs, permissions, and worst relevant failure.
2. Map the change to test IDs in this document and application correctness requirements.
3. For a vulnerability fix, create a regression test that fails on the old implementation and passes after the fix.
4. Implement the smallest complete fix; preserve legitimate behaviour.
5. Run focused tests, then affected integration tests. Run broader checks when shared boundaries change.
6. Inspect the diff for bypasses, swallowed errors, disabled limits, weakened auth, unsafe rendering, and leaked secrets.
7. Run applicable static/dependency/secret checks and triage results by reachability and consequence.
8. Record exact checks and results. State what was not tested.

Do not use blanket coverage percentages or a large number of tests as security proof. A meaningful test must exercise a relevant failure path, real boundary, or invariant. Test both allowed and denied actions. Prefer deterministic clocks and controlled external fixtures to fragile live calls.

For source/auth/schema/graph changes, run the critical integrity and authorisation suite. For interface rendering changes, run browser tests with malicious text and the normal interaction flow. For documentation-only changes, validate documentation and examples rather than pretending an unrelated security suite proves anything.

## 7 Relevant tools and their limits

| Tool | Use | Does not prove |
|---|---|---|
| [pytest](https://docs.pytest.org/en/stable/how-to/fixtures.html) | Backend/unit/integration and regression checks | Security if authorisation is mocked or assertions are weak |
| [Hypothesis](https://hypothesis.readthedocs.io/en/latest/) | Property tests for timestamps, duplicates, ordering, ranges, graph bounds | Correctness of an incorrect invariant |
| Browser test framework already used by the team | XSS, role flow, caching, replay, and accessible interaction | Server authorisation by checking hidden buttons alone |
| [Bandit](https://bandit.readthedocs.io/en/latest/) | Suspicious Python constructs | Complete application-logic security |
| [Semgrep](https://semgrep.dev/docs/) | Relevant static rules for the actual stack | Absence of exploitable issues when a scan is clean |
| [pip-audit](https://github.com/pypa/pip-audit) or [npm audit](https://docs.npmjs.com/cli/commands/npm-audit/) | Known dependency advisories | Application-specific exploitation or unknown vulnerabilities |
| [Gitleaks](https://github.com/gitleaks/gitleaks) | Secret detection, including relevant repository history | Detection of every possible secret |
| [ZAP baseline](https://www.zaproxy.org/docs/docker/baseline-scan/) | Spider and passive findings | Active exploit coverage or business-logic testing |
| [ZAP API scan](https://www.zaproxy.org/docs/docker/api-scan/) | API scanning from a supported definition, including active tests | Full role/scope coverage without correct configuration |

Use repository-pinned versions and actual project commands. Preserve reports and triage findings. Do not run automatic dependency-fix commands blindly; review changes and rerun affected checks. Audit services may receive dependency metadata; choose local/offline rules for private code unless the team's service use is authorised.

Run active scans only against the designated local or staging target with disposable data, bounded requests, dedicated test credentials, and disabled external notifications/collectors where necessary. Do not point fuzzing or load tools at NWS, USGS, another team's infrastructure, or production services without the relevant authorisation.

## 8 Integrate security into the 36 hours

| Window | Security work | Owner |
|---|---|---|
| Hours 0 to 2 | Permission matrix, trust-boundary map, test identities, protected-field list, limit defaults | C and E with all owners |
| Hours 2 to 10 | Validation, auth, immutable evidence, safe rendering, initial negative tests | Each owner; E integrates |
| Hours 10 to 16 | HTTP-level authorisation and integrity suite, delay/copy/replay tests | B/C/E; D browser checks |
| Hours 16 to 24 | SSRF/parser/prompt-injection checks; bounded model experiments | A/B/C/E |
| Hours 24 to 30 | Dependency/secret/static checks, controlled scans, concurrency/load and privacy checks | E coordinates all fixes |
| Hours 30 to 36 | Freeze features, rerun critical suite, verify release config, preserve backup | All owners |

A owns source-fetch/parser boundaries. B owns freshness/fusion/model integrity. C owns authentication, permissions, persistence, transactions, and graph bounds. D owns rendering, browser/session behaviour, and cached-state display. E owns adversarial fixtures, cross-component tests, scans, and release evidence.

Fix first: unauthorised mutation or private access, code/script execution, secret leakage, SSRF, review/source impersonation, replay contamination, and feasible exhaustion of the assessed deployment. Severity depends on impact, exposure, privileges, and reproduction, not only a scanner label.

## 9 Release gate for the bounty round

- [ ] Protected routes deny missing, invalid, wrong-role, wrong-object, and wrong-property requests.
- [ ] Legitimate roles can still complete their intended workflows.
- [ ] Client metadata cannot create authority, approval, trusted origins, or fresh receipt times.
- [ ] Rejected and failed operations leave no partial trusted state.
- [ ] Duplicate/order/concurrency/replay tests preserve evidence integrity.
- [ ] Reports and model outputs render safely in every display/export path.
- [ ] Source fetching, files, parsing, queries, graphs, and model calls are bounded.
- [ ] No credentials are present in client bundles, logs, errors, or committed history.
- [ ] Release configuration protects debug, review, replay, reset, and experiment routes.
- [ ] Static, dependency, secret, integration, browser, and applicable scan findings are triaged.
- [ ] No unresolved confirmed critical/high-impact exploit remains in the exposed feature set.
- [ ] Deferred findings have a documented mitigation; an exploitable risky feature is disabled server-side where appropriate.
- [ ] Backup, reproducible startup, disposable test environment, and final commit identifier are recorded.
- [ ] Test report lists exact commands, passed/failed checks, untested areas, and model assumptions.

A passing checklist is release evidence, not a guarantee that no vulnerability exists. Preserve the ability to reproduce and patch a reported issue quickly.

## 10 Bug-bounty response procedure

Reproduce the report on a disposable copy of your own app. Record the endpoint, actor, steps, minimal input, expected/actual result, state impact, logs, and commit. Add a focused failing regression test, fix the underlying boundary, check related routes, and rerun the critical suite.

If a secret was actually exposed, revoke or rotate it and inspect relevant activity rather than only deleting it from a file. If evidence was tampered with, preserve audit records and restore/reassess affected claims and dependent decisions. Do not erase the evidence needed to understand the incident.

Use the companion agent rules as standing development instructions. Add every confirmed vulnerability to the regression suite so subsequent changes cannot quietly reintroduce it.


## 11 Database-layer enforcement (added 14 Oct 2026)

The database in `db/` enforces part of this catalogue at the SQL boundary, below the API. Tests: `db/tests/*.sql`
(`docker compose run --rm test`). **This is only the database layer**: no API, interface or collector exists yet, so the
HTTP, browser and network scenarios below are not covered. The expected-SQLSTATE assertions have not yet been individually
audited for firing for the intended reason; do that review before relying on them.

| ID | What the database does | Where | Not covered |
|---|---|---|---|
| S09 | the API role cannot UPDATE/DELETE evidence or write assessments, tasks, origins, relations, model output | `60_` | request-schema rejection of forbidden fields (API) |
| S10 | `ingested_at` is overwritten by the server; the API role has no column grant for it | `10_`, `60_` | |
| S11 | live observation time beyond receipt (+ skew) is rejected; unknown time must carry no timestamps | `10_` | quarantine routing (collector) |
| S12 | copies cannot add verified independent origins or reset age | `20_` | detection of copies (engine) |
| S13 | a verified origin cannot be written by the API role; declared origin is stored separately | `60_` | |
| S15 | latest observation unaffected by an older late arrival; late older *version* does not displace newer | `20_` | |
| S17 | a task resolves only through a recorded review resolution with evidence for the right entity, property and time | `30_`, `60_` | reviewer scope checks (API) |
| S18, S43 | unique source identity, task `dedupe_key`, assessment `input_hash` make retries no-ops | `10_`, `30_`, `40_` | worker-restart behaviour |
| S19 | illegal task transitions rejected | `30_` | concurrent-update races (not tested) |
| S20 | one live edge per (from,to,type,method); bounded, cycle-safe traversal | `30_` | |
| S22, S23 | mode/basis pairs enforced; synthetic evidence cannot enter a live assessment; evidence after the cutoff rejected; live evaluation time cannot be in the future | `20_`, `40_` | request parameters (API) |
| S28, S37 | collector config must carry a host allowlist, payload and time limits | `60_` | the fetch code that must obey them |
| S31, S32 | finite numbers, 64-hex checksums, bounded geometry, no path traversal in storage URIs | `10_`, `60_`, `70_` | parsers, uploads |
| S40 | credential references cannot be inline secrets | `60_` | bundles, logs, history scans |
| S42 | trigger/constraint failures abort the whole statement; tests run each denied write in a sub-transaction | all | multi-step API transactions |

Not covered at all yet: S01-S08, S14, S16, S21 (scope), S24 (lifecycle rules), S25-S27, S29, S30, S33-S36, S38, S39, S41, S44.
