# Evidence search and comparison: first slice

## What an analyst can demonstrate

Select **Demo flood (fictional replay scenario)**, open **Evidence explorer**, and search for `Road R12 bridge approach closed`. The result shows the report wording, value, place scope, source, observation time, receipt time, and review state. **Find related reports** on the original road inspection finds a close republication, an English paraphrase, and a Hindi translation. Their declared common origin is shown as a claim from the sources, not an independently verified fact. Compare the original with the independent field observation to see disagreement, with the later road inspection to see a possible state change, and with the westbound observation to see a scope mismatch.

The optional **Include similar meaning (Vertex)** checkbox is for finding candidates. It does not assign trust, prove duplication, resolve disagreement, or generate an answer. The user submits a query explicitly; no embedding call runs for every keystroke. Plain word search continues if Vertex is disabled or unavailable.

## Data path

1. An immutable `core.records` row holds the imported or submitted payload and receipt time. `analysis.claims` stores the extracted/typed observation with entity, property, value, scope, observation interval and origin fields. `core.datasets` and `core.organizations` identify its publishing channel and organization. Review history stays in `analysis.claim_review_state_at`.
2. Migration `0094_evidence_search.sql` derives one `analysis.search_passages` row per observation claim. Its precedence is a claim's `qualifiers.passage`, then record `payload.text`, then `payload.note`, then a **labeled typed-field summary**. The summary must never be presented as a source quotation. The derived table has a PostgreSQL full-text GIN index and a trigram GIN index. It can be rebuilt from records and claims.
3. `app/scripts/index-evidence.js` optionally sends the passage to Vertex `gemini-embedding-001` with `RETRIEVAL_DOCUMENT`, and stores the vector, model and text hash in `analysis.passage_embeddings`. A changed passage hash is not used with an old vector. The web read role cannot write embeddings. This is a resumable offline backfill; the default target is the synthetic demo incident.
4. `/api/incidents/:key/evidence/search` searches the complete incident's visible claims using PostgreSQL lexical matching. With explicit opt-in, the server embeds the query as `RETRIEVAL_QUERY`, caches repeated queries for 15 minutes, scores indexed passages by exact cosine at current demo scale, and combines ranked lists. `/related` also uses source-origin references when present. `/compare` fetches two visible source passages and applies deterministic place, property, scope, value and time rules. No model generates the classification.
5. All three endpoints require an analyst or responder session with access to the incident. They use `records_known_at` and review state at the requested cutoff, so a replay does not reveal a record received after that time. Gold evaluation labels live in owner-only `sim` tables and are not read by the application or sent to Vertex.

## Populate real evidence defensibly

For each distinct source item, retain its original text or a directly attributable excerpt, source URL or stable external identifier, publishing organization and channel, publication time, **receipt time**, language, and the exact place/property/section/direction it describes. Keep observation time separate from publication and receipt times. Record a source-declared upstream reference if a post republishes another item; mark independently verified provenance only after verification. Store review decisions separately from the source text. Avoid treating a repost, translation, and paraphrase as three independent witnesses.

The present database has **12,307 searchable observation passages**, of which **10,596 are generated typed-field summaries**, **599 quoted passages**, **572 report-text passages**, and **540 report notes** (local dev snapshot, 15 October 2026). This makes lexical lookup broad, but much of the corpus cannot support rich textual similarity or source quotation. A production intake should prioritize a small number of attributable original passages from multiple actual channels before mass embedding. Keep fictional demo items in the synthetic incident and clearly labeled. The importer should reject missing receipt time or ambiguous incident/place scope, and queue uncertain extraction for review rather than inventing a location or value.

## Reproduce locally

With the local dev PostgreSQL profile and `.env` configured:

```powershell
npm run evidence:demo
npm run evidence:index -- demo-flood-01 100
npm run evidence:evaluate
node --env-file-if-exists=.env --env-file-if-exists=.env.app.local app/scripts/evaluate-evidence.js --hybrid
npm run web:build
npm start
```

`evidence:index` defaults to an 11 second pause between Vertex requests and skips already indexed passages; a quota error stops the run safely and a rerun resumes it. The script requires `APP_INGEST_DATABASE_URL`, `AI_PROVIDER=vertex`, `GOOGLE_CLOUD_PROJECT`, and working Application Default Credentials or workload identity. It processes synthetic incidents by default. For a non-synthetic incident, it additionally requires `--include-live` and `AI_SEND_USER_CONTENT=true`, after the operator has checked data handling and source rights. Do not run it on bulk live data without a reviewed ingestion policy.

## Measured first-slice evaluation

The fixture has seven new, explicitly labeled items: original alert, close copy, paraphrase, Hindi translation, independent conflicting observation, later genuine state change, and westbound different scope. Query labels cover exact wording, paraphrase, misspelling, translation, and an unrelated negative query. Labels are kept outside the records the search reads.

On the local dev snapshot, lexical search achieved mean recall@5 **0.75** across the four positive labeled queries; adding Vertex embeddings raised it to **0.875**. Both modes returned **no results** for the unrelated fifth query. All six labeled comparison pairs were classified correctly in both runs. The three labeled copies appeared within the first ten related results. The independent conflicting observation was not marked as sharing an upstream origin. These are tiny scenario checks, not statistically meaningful accuracy claims. The Hindi query remained only **0.5 recall@5** with Vertex. Lexical query latency varied roughly **77–380 ms** across local runs. The first cold hybrid query took about **14–16 s**; the later queries took about **0.6–2.5 s**. A batch of Vertex calls hit HTTP 429 after six embeddings; rerunning completed the remaining item. Model latency, rate limits, and unindexed passages are visible limitations.

PostgreSQL stores embeddings as `real[]` and scores them exactly. The semantic branch applies an initial cosine floor of **0.60**: the seven labeled road passages scored about **0.49–0.54** for the unrelated football query and **0.64–0.76** for a relevant road paraphrase. This threshold prevents the obvious nearest-neighbor false positive in this scenario, but requires calibration on a larger, varied set of positive and negative queries before real deployment. This avoids introducing a second search service or a pgvector dependency for the small demo; it is not an approximate nearest-neighbor design for a large corpus. Before scaling, measure `EXPLAIN ANALYZE`, recall, and p95 latency on realistic incident sizes. Consider pgvector or a dedicated search service only when those measurements justify it. The current lexical query has indexed full-text and trigram columns but also contains non-indexed match branches, so the presence of indexes alone does not prove every search uses them efficiently.

## Google Cloud access

For the deployed identity that actually calls the embedding model, enable the Agent Platform/Vertex AI API in a billed project and grant **Agent Platform User** (`roles/aiplatform.user`). The Google documentation lists that role for ADC-based model calls. Enabling the API is an administrator action requiring `serviceusage.services.enable`; it is not a role needed by the application service account. Local embedding calls succeeded with local ADC, but that does **not** establish the deployed `feelfree-app` service account's IAM binding. Confirm the actual project ID and service account before using `gcloud projects add-iam-policy-binding`; `PROJECT_ID` in an example command is a placeholder, not a literal value.

No Vertex AI Search datastore, Elasticsearch, OpenSearch, BigQuery, Cloud Storage, or new IAM role is required for this slice. "Vertex search" here means Vertex embeddings plus retrieval in PostgreSQL. Database roles and connection access remain separately required. [Google setup and IAM](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start); [Google text embeddings](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/embeddings/get-text-embeddings).

## Boundary to a later RAG feature

This slice is retrieval and evidence comparison, not RAG answer generation. A later answer feature could use these cited, cutoff-safe passages as retrieved context and require the generated answer to link back to them. It should be evaluated for citation support and abstention before showing it to end users.
