# Staff assistant, graph, and ingestion

The staff assistant follows the Datathon KSP interaction pattern: one question produces a grounded explanation and a task-specific widget. Typed chat and bidirectional voice call the same read-only functions, so the displayed evidence does not depend on the input mode. The analyst and responder catalogs differ by role.

## What a question can show

| Function | Widget | Operational use |
| --- | --- | --- |
| `get_picture` | Place picture | Current observations with their age and cutoff. |
| `find_evidence` | Evidence results | Searchable passages and source references. |
| `compare_reports` | Claim comparison | Two reports and the times and provenance behind each. |
| `get_disagreements` | Disagreement queue | Claims needing review, with links to comparison. |
| `trace_connections` | Focused graph | Bounded neighborhood of a place and its evidence or reviewed dependencies. |
| `get_field_checks` | Field checks | Assigned responder checks, reasons, and desired observation times. |
| `get_model_context` | Model context | Stored candidate Chronos assessments and horizons, labeled as candidate output. |
| `get_source_gaps` | Source gaps | Feeds with a failed collection or stale observations. |

The widget payload is produced by a server function. The language model can select a function and explain its result, but cannot create widget data or claim a relationship absent from the database. Learned `ASSOCIATED_WITH` edges are labeled as statistical associations; they are not treated as physical dependencies. Every answer remains tied to the incident and the user's role.

## Data path

1. A file, field report, voice note, or registered HTTPS feed enters the existing SIGNAL pipeline. The feed command performs one bounded fetch, then uses the same judge, extraction, validation, quarantine, and append-only ledger as other inputs.
2. Committed claims update the lexical passage index and create `claim → ABOUT → entity` graph provenance. Existing claims are backfilled at migration time without inventing an earlier knowledge timestamp.
3. A supervised `evidence:watch` worker polls for new or changed passages and stores Vertex embeddings for semantic search. It is scoped to an explicit incident. The existing `evidence:index` command remains available for bounded runs and dry runs.
4. The optional Chronos/Gemini model stage reads committed evidence and writes candidate assessments. The assistant displays those as model context, separately from observed facts.
5. Analyst and responder functions read the same incident snapshot and produce different widgets for review, explanation, or a field verification task.

The graph is held in PostgreSQL's typed `analysis.nodes` and `analysis.relations` tables. Traversal uses the existing bounded `analysis.neighborhood` function with its knowledge-time cutoff. An `ABOUT` edge means that a claim was recorded for a place; it does not increase that claim's trust score by itself. Source health and observation freshness remain separate signals.

## Operating the new pieces

Apply migrations `0095_claim_graph_projection.sql` and `0096_incident_feeds.sql` through the repository migration runner. Register a feed in `core.datasets` and `raw.collector_configs`, then attach its dataset to an incident in `workspace.incident_feeds`. Run `python -m signal_pipeline collect-feed --incident INCIDENT_KEY --dataset DATASET_KEY` on that feed's schedule. See [pipeline usage](../pipeline/README.md) for registration details and optional `--llm` and `--model` stages.

For continuous semantic search, start one supervised worker per incident with `npm run evidence:watch -- --incident INCIDENT_KEY`. Live incidents also require `--include-live` and `AI_SEND_USER_CONTENT=true`. Vertex credentials, `AI_PROVIDER=vertex`, and `APP_INGEST_DATABASE_URL` must be configured. The worker never starts automatically with the web server.

The assistant is available to signed-in analysts and responders from the **Assistant** navigation item. Its text route is `/api/incidents/:key/assistant`; its voice route is `/api/staff/live`. The browser needs microphone and audio output permission for voice. The response widgets work with typed chat when voice is unavailable.
