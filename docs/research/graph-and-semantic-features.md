# Graph and semantic-vector features: what carries over from Datathon-KSP, and what to build here

**Checked:** 15 October 2026. Sources:
- Team-Moov/Datathon-KSP code (cloned at the default branch).
- This repo's migrations, `sim/`, and the running dev database `fftrust-db-1` (read-only queries).
- Google's [embeddings page](https://ai.google.dev/gemini-api/docs/embeddings) and
  [pricing page](https://ai.google.dev/gemini-api/docs/pricing).

Nothing below is built yet. Statuses use the [feature register](../feature-register.md) vocabulary.

---

## 1. TL;DR

- **The graph is already here, and it's a better fit than KSP's.** `analysis.nodes` / `analysis.relations` are typed
  edges with families (provenance / evidential / domain / learned / workflow), *knowledge time*, method, review status
  and a bounded, replay-safe `analysis.neighborhood()`. KSP needed Neo4j plus NetworkX for less. **Don't add a graph
  database.** Compute in SQL or a small Node/Python job, and write results back as edges or `ml.predictions`.
- **The highest-value semantic feature is copy / origin detection.** Group forwards, retweets and "authorities said"
  lines with the upstream observation they repeat, so ten copies stop counting as ten confirmations. KSP's MO-linkage
  model is the direct template.
- **Fix the simulator before measuring anything.** In the dev DB, all **260 of 260** simulated copies can be
  identified without any model:
  - the label sits in `core.records.payload.copy_of`;
  - `declared_origin_key` is the exact upstream key;
  - each copy carries its original's **exact** observation time and value.

  Any score on this data would only measure the simulator. Details in §4.
- **pgvector is not installed** in the `postgis/postgis:16-3.4` image. Only `pg_trgm`, `fuzzystrmatch` and `postgis`
  are available. At current scale (12,300 claims; about 1,000 unstructured texts per run) you don't need it. See §6.

---

## 2. What Datathon-KSP actually built, and what transfers

| KSP component (file) | What it does | Transfer to FeelFree | Verdict |
|---|---|---|---|
| Multiplex graph, `ananya-work/features/graph_utils.py` | Person–person edges kept **typed** (co-offending, MO-similarity, financial), not collapsed; `as_of_date` snapshots | Already native: relation families plus `known_from/known_to` replay. The **leakage note** carries over word for word (§4) | Reuse the idea, not the code |
| Louvain + PageRank + betweenness, `graph_features.py`, `backend/.../network_analysis.py` | Communities, "leaders", "brokers" | Meaningful only on the **provenance graph** (which sources amplify, which are upstream hubs), §5B. On the entity graph (30–60 nodes per run) it's decoration | Partial |
| MO linkage, `models/mo_linkage/train_siamese.py` | TF-IDF + contrastive projection head clusters narratives by hidden signature; tuned distance threshold; recall@k vs raw TF-IDF baseline. Ground truth used **only** for pairs and eval | **Copy / origin clustering** (§5A). Same shape: hidden "upstream observation" instead of hidden "series". KSP's docstring names the upgrade it couldn't make (multilingual pretrained encoder); here that's Gemini Embedding 2 | **Yes, core** |
| node2vec + logistic regression link prediction, `models/lead_rec/`, `eval/link_pred_holdout.py` | Predicts future edges; validated by **temporal holdout** (train on graph 6 months earlier, test on edges that appeared later) | The **temporal-holdout method** carries over to proposing `MAY_AFFECT` / `ASSOCIATED_WITH` candidates. node2vec does not: graphs are too small | Method yes, model no |
| Random Survival Forest, `models/risk_score/train_survival.py` | Time-to-event with right-censoring; concordance vs baseline; SHAP fails on RSF, falls back to permutation importance; "centrality dominates" | **Persistence-until-change**, i.e. how long "road open" stays true. `ml.target_definitions.kind` already has `persistence_until_change`. Code shape reusable (scikit-survival) | **Yes** |
| Entity resolution, `backend/.../entity_resolution.py` | difflib name similarity + alias overlap, **auto-merge at 0.85** (`human_verified=False`) | Place-name matching from text ("Bridge No. 7 approach" vs "the bridge near Sundarpur"). But FeelFree's rule is stricter: aliases are `candidate` until confirmed, and proximity or names never confirm | Idea yes, threshold auto-merge no |
| Fairness audit, `eval/fairness_audit.py` | Does the model work equally well per district? Does the dominant feature proxy geography? | **Coverage-equity audit**: are some zones, languages or source types systematically staler or more often wrong? §5H | **Yes, cheap** |
| Embeddings, `backend/.../embedding_service.py`, `vector_repository.py` | Vertex `text-embedding-005` pinned to 384 dims in pgvector; `RETRIEVAL_DOCUMENT` task type; backfill throttled after a live quota hit | Retrieval for `rumorCheck` / `explainWhy` (§5F). Pin model id and dimensions per row and re-embed on change, as KSP's docstring warns | Yes |
| Append-only versioned outputs | Re-runs add rows, never overwrite | FeelFree enforces this in triggers already (`ml.predictions`, relations) | Already here |

**Don't copy from KSP:**
- `vector_repository.similarity_search` builds its `WHERE` with f-strings. The values are enum/UUID-typed, so the risk is
  low, but parameterise anyway.
- The Neo4j sync layer (`graph_sync_service.py`, `core/graph_db.py`). FeelFree deliberately keeps the graph in
  Postgres.
- Score-threshold auto-merges.

---

## 3. What FeelFree has to build on (checked in the dev DB)

| Thing | State |
|---|---|
| Simulated runs | 12 (3 hazards × 4 presets, seed 42), **12,300 claims** |
| Claims with a verified origin | 11,184; the other 1,116 (citizen + news) have none |
| `core.record_links` | 272 `supersedes` (verified, `sequence_number`), 260 `derived_from` (**unverified**, `declared_origin`) |
| `analysis.relations` | **5 rows total**: 3 `DERIVED_FROM`, 1 `MAY_AFFECT` (`prepared_demo_hydrology`), 1 `DEPENDS_ON`. The sim loader writes `record_links`, not graph edges |
| Comparisons | Table exists (`analysis.comparisons`, incl. `semantic_mismatch`); the workspace computes a limited version at read time |
| ML guards | Causal-only snapshots, knowledge-cutoff checks, and `analysis.assessment_predictions` as the **only** path from ML into assessments (roles `context` / `reconfirmation_flag`) |
| Hidden truth | `sim.truth` run-length segments; owner-only; `sim/picture_accuracy.sql` scores the displayed picture hourly |
| Extensions | `postgis 3.4.3`, `pg_trgm 1.6`, `fuzzystrmatch 1.2`. **No `vector`** |

The relation-type table already encodes the policy we want: `ASSOCIATED_WITH` is "learned … never a confirmed physical
relation", and `MAY_AFFECT` is "reviewed domain relation; proximity alone is not enough". Every feature below writes
into these existing slots instead of inventing new semantics.

---

## 4. Simulator leakage: fix first

Measured on the dev DB:

```
records with payload.copy_of = 260   payload.rumour = 138   payload.eyewitness = 174
derived_from pairs = 260; pairs where copy and original share exact observed_end AND value = 260
```

Where it comes from (`sim/sources.js`, news block):
- `payload: { …, copy_of: orig.key }`
- `declared: orig.originKey`
- `C(c0.entity, c0.variable, c0.value, c0.obsEnd, …)`, which copies the upstream `obsEnd` exactly
- rumours marked `payload.rumour = true`
- all texts come from one `phrase()` template, so every mention of a fact is the same sentence

This is the same trap KSP documented for MO edges ("can't honestly be included … without leaking future information").
Proposed fixes, small and in `sim/` only:

1. Move `copy_of`, `rumour` and `eyewitness` out of the evidence payload into a new owner-only `sim.report_truth(run_key,
   report_key, kind, copy_of)`, like `sim.truth`. Keep `forwarded`, `platform` and `text`, which real posts do show.
2. Declared origin on copies: real forwards say "authorities said" or "per CAL FIRE". Emit an organisation-level
   declaration (`declared_origin_key = 'org:official'`), never the exact upstream key.
3. Copies should not inherit the upstream time. Give them an `interval` from the text ("this morning", or none), so
   time is evidence with uncertainty, not a hidden join key.
4. For evaluation, extract claims from `payload.text` (Gemini, the designed "real text extraction"), not from the
   loader's generated claims.
5. Make text non-trivial: for a held-out slice, have Gemini paraphrase and translate posts into **hi / kn / ja**. That
   is KSP's "paraphrased MO series" test, here also testing multilingual copies.

Until then, label any copy-detection score "measures the simulator" (the register already says this about
`picture_accuracy.sql`).

---

## 5. Candidate features

Effort assumes one person who knows the repo. "Writes to" means existing tables unless marked **new**.

### A. `copyJudge`: semantic copy / origin clustering. **Build first.**

- **Question answered:** handoff Q5, "are apparently independent reports copies of one upstream observation?"
- **Pipeline:**
  1. *Block* in SQL: candidate pairs with the same `entity_id` + `variable_key`, compatible value, and the later claim
     arriving within a window after the earlier one (the sim's copy delay is lognormal around 60 min).
  2. *Score* three ways and compare:
     - (i) `pg_trgm` `similarity()` on normalised text, the free baseline;
     - (ii) Gemini Embedding 2 cosine;
     - (iii) a Gemini Flash-Lite judge returning `{same_upstream: yes|no|unclear, cue: "authorities said"|"FWD"|…,
       quote}`, used only for the uncertain middle band.
  3. *Propose* a `DERIVED_FROM` relation with method `model:copyjudge-v1`, `quality_status='unreviewed'`, the
     evidence JSON (scores, cue, quote) and `confidence`.
  4. An analyst confirms. Only then does server-side processing assign `verified_origin_id`. The column grants already
     forbid anything else.
- **Independence count:** distinct verified origins among `SUPPORTS` claims. Show "4 reports, 1 independent origin".
- **Evaluate** (after §4) against `sim.report_truth`:
  - pairwise precision/recall and recall@3, as KSP did;
  - cluster purity;
  - the downstream effect: does `picture_accuracy.sql`'s `pct_wrong` fall when copies are collapsed?
  - Baselines: exact text match, and trigram.
- **Cost:** about 1,000 short texts per run × 12 runs ≈ well under 1M tokens. At $0.20/1M (Embedding 2 text) that's
  cents.
- **Effort:** about 1 day including evaluation. **Value:** highest. It's the "sources conflict" story made visible.

### B. Provenance graph metrics: amplifiers and cascades

- Once `DERIVED_FROM` edges exist, compute in SQL with recursive CTEs (no NetworkX):
  - per source or channel: **amplification ratio** (copies emitted per original);
  - **copy-delay distribution**;
  - **cascade depth** (copy of a copy);
  - **laundering paths**, where a rumour becomes "authorities said" after two hops.
- PageRank on reversed `DERIVED_FROM` gives the upstream hubs. This is the one place KSP's centrality idea is meaningful.
- **Use:**
  - `copyJudge`'s cascade view;
  - `analysis.source_profiles.typical_delay_seconds`, written with `basis='assumption'` until a reviewer marks it
    `calibrated` (already enforced).
- **Effort:** about half a day. **Value:** high on stage. **Risk:** depends on A.

### C. Staleness propagation over domain edges: `relevantChangeSensor` on the graph

- When an upstream entity changes (a gauge crosses `warning`, a JMA tier rises, a perimeter grows), walk
  `analysis.neighborhood(start, p_relation_types => '{MAY_AFFECT,DEPENDS_ON}', p_cutoff => now)`.
- Flag every downstream claim **observed before the change** as needing reconfirmation. Write an assessment with the
  reason, and a verification task, deduplicated by the existing task rules.
- This is the master-handoff example ("road reported open at 10:00 … river-rise observation arrives later") built on
  the bounded traversal that already exists.
- **Missing piece:** edges. There is 1 `MAY_AFFECT` row. The flood world already knows each road's nearest gauge and
  flooding threshold (`sim/hazards/flood.js`: `nearest(x)`, `thr`). The tsunami and wildfire worlds have zone↔station
  and zone↔perimeter equivalents.
  - Have the loader emit these as `MAY_AFFECT` with method `prepared_demo_hydrology` (or `prepared_demo_<hazard>`),
    `quality_status='reviewed'` by a named demo actor.
  - Label them as prepared world knowledge, the equivalent of a hydrologist's map, not learned.
- **Evaluate:** for each flag, did the downstream truth actually change within N hours (precision), and how many real
  changes got a flag first (recall, lead time)? Baseline: a fixed age threshold alone.
- **Effort:** about 1 day. **Value:** high. It answers "say when the picture may no longer be reliable" with a reason.

### D. Learned co-change links (`ASSOCIATED_WITH`): KSP link prediction, right-sized

- With 12 roads and 3 gauges per run, node2vec has nothing to learn. Instead, compute **lagged co-change statistics**
  from history: P(entity B changes within Δ after A changes), with lift over B's base rate.
- Propose `ASSOCIATED_WITH` (learned family, method `model:cochange-v1`, confidence, evidence `{lag, support, lift}`) as
  **candidates for an analyst to promote** to `MAY_AFFECT`. The schema already says learned ≠ physical.
- **Validate with KSP's temporal holdout:** learn from seeds 1–k and test on unseen seeds. Within one run, learn on
  the first half and test on the second.
- **Effort:** about 1 day. **Value:** medium. A stretch goal after C.

### E. Persistence curves → hazard-aware freshness (KSP survival model)

- **Target:** `persistence_until_change`, the time from an observation until the true value changes, right-censored at
  run end. Labels come from `sim.truth` (exact change times), so they are **simulator-calibrated** and must be labelled
  as such.
- **Step 1, honest baseline:** Kaplan–Meier per (hazard, entity_type, variable). This directly replaces the
  `sim-demo-v1` "illustrative, not calibrated" thresholds with "50% of road-open observations stayed true for ≥ X h".
  The register lists hazard-aware thresholds as *designed*, and notes rich tsunami runs "look mostly stale".
- **Step 2:** a Random Survival Forest with graph features:
  - upstream gauge trend at observation time (via `MAY_AFFECT`);
  - minutes since the nearest neighbour changed;
  - count of contradicting claims (from comparisons);
  - source class.

  Report concordance against KM, as KSP did against severity-only. Use permutation importance (KSP found SHAP fails on
  RSF).
- **Output** goes to `ml.predictions` → `analysis.assessment_predictions` with role `reconfirmation_flag`: "probability
  still valid at this age: 0.42". It is never written as a claim. The bridge trigger already enforces cutoffs and modes.
- **Effort:** KM about 3 h; RSF about 1 day. **Value:** high. It is the quantitative version of the project's title.

### F. Semantic retrieval for `rumorCheck` / `explainWhy`

- Embed record passages and official items. For a pasted forward or screenshot (Gemini reads it first), retrieve the
  nearest official items **filtered by knowledge time before ranking** (`known_from <= cutoff`), so replay and the
  "as of when" answer stay honest.
- Then: "this repeats the 09:10 bulletin; status changed at 10:15."
- Embedding 2 is multimodal (images up to 6 per request, PDFs up to 6 pages), so a screenshot can be matched directly as
  a fallback to OCR.
- **Effort:** about half a day once A's embeddings exist. **Value:** high for the public view.

### G. Place-entity resolution from text

- Text mentions ("the bridge near Sundarpur", a Kannada transliteration, "Embankment rd") are matched to
  `core.entities` in three steps:
  1. PostGIS blocking (within the incident extent);
  2. `pg_trgm` / `fuzzystrmatch` on names;
  3. embedding similarity for paraphrase and transliteration.
- Results are written to `core.entity_aliases` with `status='candidate'` and namespace `text:<dataset>`. An analyst
  confirms. Never KSP-style auto-merge.
- **Effort:** about 1 day. **Value:** medium. It's required anyway once real text extraction runs.

### H. Coverage-equity audit (KSP fairness audit)

- Pure SQL per zone, source type and (later) language:
  - share of displayed items past their freshness rule;
  - `pct_wrong` from picture accuracy;
  - median delivery delay.
- Flag zones that are systematically staler: "Zone 6 relies only on citizen reports; median age 3.1 h vs 0.8 h
  elsewhere".
- The sim doesn't model language yet. Add a `language` attribute to sources when you translate (§4.5).
- **Effort:** about 3 h. **Value:** medium-high. Judges like it, and it reuses KSP's framing directly.

### I. Skip

- **Neo4j / a graph database:** the DB already does typed, time-aware traversal with ceilings.
- **node2vec / GNN / temporal graph networks:** too few nodes; the register already marks TGN as blocked on data.
- **Louvain on the entity graph:** communities of 30 nodes carry no information. Geography already groups them.
- **Embedding-based contradiction detection:** the controlled vocabulary (`VOCAB`, `ref.variables.allowed_values`)
  already normalises "closed" vs "restricted". Use embeddings only to *find* the entity and variable (G), then let the
  rule-based comparison classify.
- **A pgvector HNSW index now:** premature at this scale (§6).

---

## 6. Where vectors live (schema proposal, not applied)

Option 1, recommended now: a **new** append-only table in the `ml` module (embeddings are derived data, never evidence):

```sql
CREATE TABLE ml.embeddings (
  embedding_id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  record_id      bigint REFERENCES core.records,     -- or claim_id for claim-level text
  text_sha256    ops.sha256_hex NOT NULL,             -- exact input embedded
  model_id       text NOT NULL,                       -- e.g. 'gemini-embedding-2'
  dims           integer NOT NULL,
  instruction    text,                                -- Embedding 2 has no task_type; the prompt prefix is part of identity
  vec            real[] NOT NULL CHECK (cardinality(vec) = dims),
  data_mode      text NOT NULL REFERENCES ref.data_modes,
  created_at     timestamptz NOT NULL DEFAULT ops.server_now(),
  UNIQUE (text_sha256, model_id, dims, instruction)
);
```

Compute cosine in the app. At about 1–10k vectors that takes milliseconds.

Option 2, later: a custom image `FROM postgis/postgis:16-3.4` plus the Debian `postgresql-16-pgvector` package (KSP's
`run_all.sh` installs the same package), then `vector(768)` with an HNSW index. Do this only past roughly 100k vectors.

Either way: Embedding 2 and `gemini-embedding-001` spaces are incompatible, so the model id is part of the identity,
as KSP's embedding docstring warns. Use 768 dims (one of Google's recommended sizes). Embedding 2 normalises truncated
dimensions automatically. Store the instruction prefix, because with no `task_type` it changes the vector.

---

## 7. Suggested order

| # | Step | Effort | Depends on |
|---|---|---|---|
| 1 | Sim leakage fixes (§4.1–4.3) + `sim.report_truth` | 2–3 h | none |
| 2 | Emit prepared `MAY_AFFECT` edges from the three world models | 2 h | none |
| 3 | `copyJudge` with trigram baseline → embeddings → judge; evaluation script | 1 day | 1 |
| 4 | Staleness propagation (C) with evaluation | 1 day | 2 |
| 5 | Kaplan–Meier persistence curves → hazard-aware freshness rules (`rule_version 'sim-km-v1'`, basis labelled simulator-calibrated) | 3 h | 1 |
| 6 | Provenance metrics + cascade view (B) | half day | 3 |
| 7 | Coverage-equity audit (H) | 3 h | none |
| 8 | Stretch: RSF (E2), co-change links (D), place resolution (G), multilingual paraphrase test (§4.5) | 1 day each | 3–5 |

Each step should add its row to the feature register with the checks actually run, and keep the "measures the
simulator" caveat until real data is in.
