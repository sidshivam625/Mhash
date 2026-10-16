// What should somebody check next? A pure function: the evidence picture in, an ordered list of verification needs out.
// Nothing here reads or writes the database, so the policy can be tested and changed without touching storage.
//
// POLICY "signal-rules-v1" (an uncalibrated product rule, stored with every task so no one mistakes it for a model):
//   a place and property needs a field check when reports disagree, when nothing has been reported, when the newest accepted
//   report is past its freshness limit, when a possible change happened after it, or when reports exist but none says when
//   they were true. A report that is only waiting for review is NOT a field-check need: the review queue already owns it.
// Order: disagreement, then no report, then furthest past its limit, then possible change, then undated.
import { createHash } from 'node:crypto';

export const POLICY = 'signal-rules-v1';
export const POLICY_NOTE = 'Uncalibrated product rule: disagreement first, then no report, then furthest past its limit. Not a model output.';

const TIER = { COMPARABLE_DISAGREEMENT: 1, NO_OBSERVATION: 2, OBSERVATION_AGE_EXCEEDS_RULE: 3, RELEVANT_CHANGE_AFTER_OBSERVATION: 4, REPORTING_GAP: 5 };

/** Why a card needs a check, as the database's reason codes. Empty means it does not. */
export function reasonsFor(card) {
  const reasons = [];
  if (card.comparison?.kind === 'disagreement') reasons.push('COMPARABLE_DISAGREEMENT');
  if (card.freshness === 'missing') reasons.push('NO_OBSERVATION');
  if (card.freshness === 'stale') reasons.push('OBSERVATION_AGE_EXCEEDS_RULE');
  if (card.comparison?.kind === 'possible_state_change') reasons.push('RELEVANT_CHANGE_AFTER_OBSERVATION');
  if (card.freshness === 'unknown_time') reasons.push('REPORTING_GAP');
  return reasons;
}

const WHY = {
  COMPARABLE_DISAGREEMENT: 'reports disagree',
  NO_OBSERVATION: 'nothing has been reported',
  OBSERVATION_AGE_EXCEEDS_RULE: 'the newest report is past its freshness limit',
  RELEVANT_CHANGE_AFTER_OBSERVATION: 'a later report suggests it may have changed',
  REPORTING_GAP: 'reports exist but none says when they were true'
};

const sha = text => createHash('sha256').update(text).digest('hex');
const ratio = (age, limit) => (age !== null && limit ? Math.round((age / limit) * 100) / 100 : null);

/**
 * @param cards        the snapshot's cards (see Workspace.snapshot)
 * @param incidentKey  scopes the keys so the same place in two incidents never collides
 * @param labelOf      variable_key -> display name
 * @returns tasks, best first, each with a rank starting at 1
 */
export function planTasks({ cards, incidentKey, labelOf = key => key }) {
  const needs = [];
  for (const card of cards) {
    const reasons = reasonsFor(card);
    if (!reasons.length) continue;
    const tier = Math.min(...reasons.map(r => TIER[r]));
    const limit = card.rule?.max_age_seconds ?? null;
    // A new report of any kind changes the trigger, so a place that goes stale again later gets a fresh task.
    const trigger = card.latest_report?.claim_id ?? 0;
    const dedupe_key = `${incidentKey}|${card.entity_key}|${card.variable_key}|${card.scope_key ?? ''}|${[...reasons].sort().join('+')}|after:${trigger}`;
    needs.push({
      dedupe_key,
      task_key: `task:${incidentKey}:${sha(dedupe_key).slice(0, 20)}`,
      entity_key: card.entity_key,
      variable_key: card.variable_key,
      scope_key: card.scope_key ?? '',
      reason_codes: reasons,
      required_observation: `Confirm the current ${labelOf(card.variable_key).toLowerCase()} of ${card.name}: ${reasons.map(r => WHY[r]).join('; ')}.`,
      priority_factors: {
        policy_note: POLICY_NOTE, tier, age_seconds: card.age_seconds, limit_seconds: limit, age_ratio: ratio(card.age_seconds, limit),
        evidence_count: card.evidence_count, verified_origins: card.verified_origins, pending_disagreement: !!card.comparison?.pending
      },
      tier
    });
  }
  // Within a tier, the property furthest past its own limit first; then a stable alphabetical tie-break.
  needs.sort((a, b) => a.tier - b.tier
    || (b.priority_factors.age_ratio ?? Infinity) - (a.priority_factors.age_ratio ?? Infinity)
    || a.dedupe_key.localeCompare(b.dedupe_key));
  return needs.map((need, index) => ({ ...need, priority_rank: index + 1 }));
}
