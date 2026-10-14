> Copied verbatim from the handoff bundle (14 Oct 2026). Database design that follows it: [../database/README.md](../database/README.md).

# Kickoff prompt for your coding agent

Read the attached `coding-agent-master-handoff.md` and the repository's applicable instructions. Use the attached build guide, predictive/schema review, security test catalogue, and agent security rules for deeper detail.

Inspect our actual repository, database/migrations, datasets, interface and tests first. Report what exists, what works, what is missing, and the real commands used for validation. Preserve the existing setup and evidence; use compatible incremental changes. Do not recreate the application or claim unrun checks passed.

Then implement the first missing end-to-end milestone: immutable timestamped evidence, correct per-property ageing, explained conflicts/relevant changes, protected API, an interactive evidence drawer and verification workflow. Give interface and visualization a dedicated workstream from the beginning. Use shared deterministic fixtures and keep synthetic replay separate from real observations.

Lead the predictive demonstration with whichever valid temporal dataset is ready first. NOAA DART 21418 is the current candidate. Start with persistence and simple forecasting baselines, past-only features and chronological evaluation. Exclude future-fitted tide products from causal features. Do not equate a measurement forecast with report truth, source reliability, coastal danger or evacuation advice.

Retain advanced graph, persistence, evidence-fusion and adaptive-verification ideas in the feature register. Show each as implemented, tested, experimental, designed or blocked, with honest assumptions/results. Do not manufacture trained outputs or calibrated percentages.

For each increment, enforce relevant server-side authorization, validation, provenance, replay isolation and resource limits. Test legitimate and adversarial behavior at real boundaries, including prohibited side effects. Run only authorized local/staging security tests. Use the supplied acceptance and S01–S44 security catalogues proportionately to the changed surface.

Continue through small integrated increments. Report what changed, actual checks/results, unresolved limitations and the next milestone. Do not deploy to production or perform destructive changes without explicit authorization. Begin with repository inspection and the first missing vertical slice.
