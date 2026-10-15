# Objective map: one loop, every feature has a job in it

**The objective.** For any place and property in a disaster, answer: *what is known, how old is it, where do reports
disagree, what is missing, and what should be checked next.* Everything in the product is one stage of a single loop.
A feature that is not a stage of this loop does not get a menu entry.

```
 CAPTURE ──► JUDGE ──► EXPLAIN ──► VERIFY ──► LEARN
   │           │          │           │          │
 sources    age, delay, why this    a person   did judging get
 arrive     conflict,   verdict,    checks     better, and which
 as raw     copies,     in the      the        source made it
 evidence   silence     evidence    thing      better
                                       │
                                       └──► new evidence re-enters CAPTURE
```

The eight questions the handoff requires every screen to help answer:

1. What was reported, by whom, for which place and time? 2. How old is it, and how late did it arrive?
3. Has something relevant changed since? 4. Do comparable sources disagree? 5. Are "independent" reports copies of one?
6. Is reporting missing, and is that a source gap, a collector failure or no coverage?
7. What supports the verdict, and what check would improve it? 8. Is this an observation, estimate, forecast, order or hearsay?

## Stages and their screens

| Stage | Screen / feature | Questions | Audience | Data it uses |
|---|---|---|---|---|
| **Capture** | Ingestion console (feeds: alerts, news, PDF reports, social) | 1, 2, 8 | analyst | `raw.*`, pipeline run log |
| | Import desk (bounded CSV) | 1, 2 | analyst | `workspace.import_jobs` |
| | Submit observation, field forms | 1, 2 | responder, public (structured) | `core.records`, `analysis.claims` |
| | Source health | 6 | analyst | `raw.collection_events` |
| **Judge** | Situation overview | 1, 2, 6 | all | evidence snapshot |
| | Area status, My places | 2 | public | snapshot, freshness rules |
| | What changed since last check | 3 | public | snapshot diff |
| | Silence (who stopped reporting) | 6 | all | expected cadence vs receipts |
| | Disagreement and copy groups | 4, 5 | analyst | claims, origins, similarity |
| | Spatial staleness map (from Priyali) | 2, 6 | all | entity geometry, freshness rules |
| | Evidence age: heat map, source timeline, decay (mine) | 2, 7 | analyst | insight endpoints |
| **Explain** | Evidence drawer | 1 to 8 | all | one claim, all its history |
| | Evidence explorer + similar reports | 4, 5 | analyst, responder | search passages, embeddings |
| | Historical replay (Priyali's causal cutoff) | 3 | analyst | knowledge-time reads |
| | Ask, explain, message checker | 7, 8 | public | grounded model output |
| **Verify** | Review queue | 7 | analyst | review events |
| | Verification tasks, field tasks, submissions | 7 | analyst, responder | tasks (to build) |
| **Learn** | Model evaluation vs baselines (Priyali's engine) | 2, 7 | analyst | `ml.*` |
| | Source ablation: what each source adds | 2, 6 | analyst | simulator truth |

## What does not get a menu entry

Share cards, route evidence, location and Plus Code, translation, voice and followed incidents are conveniences for the
public user acting on a verdict. They stay as panels inside **For you**, not as separate destinations.

## Rules

- **No duplicate screens.** One screen per question. Priyali's and my versions of the same page are merged, not both kept.
- **No hardcoded numbers.** A value on screen comes from the database or is labelled as a policy or a placeholder.
  The 3 h and 6 h staleness bands and the half-life slider in the Florence components are replaced by the database's
  freshness rules (policy) and the measured decay (evidence), shown together.
- **Severity and evidence quality never share a scale.** Unknown is never shown as safe.
- **Simulated data is labelled.** Real archive data (Hurricane Florence 2018) is labelled as an archive, not live.
