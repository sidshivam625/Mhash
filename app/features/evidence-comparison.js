export const COMPARISON_RULE_VERSION = 'evidence-pair-v1';

const value = claim => claim.value_text ?? claim.value_num;
const when = instant => instant ? new Date(instant).getTime() : null;

/** Compare what two claims actually assert. Wording similarity is deliberately not a truth signal. */
export function compareClaims(a, b) {
  const sameOrigin = a.verified_origin_id && a.verified_origin_id === b.verified_origin_id;
  const declaredOrigin = (a.declared_origin_key && a.declared_origin_key === b.declared_origin_key)
    || (a.verified_origin_key && a.verified_origin_key === b.declared_origin_key)
    || (b.verified_origin_key && b.verified_origin_key === a.declared_origin_key);
  const provenance = sameOrigin ? 'Same verified upstream origin.'
    : declaredOrigin ? 'Same declared upstream origin; this has not been verified.' : null;
  const result = (classification, reason) => ({ classification, reason, provenance, rule_version: COMPARISON_RULE_VERSION });
  if (a.entity_key !== b.entity_key) return result('spatial_mismatch', 'These claims concern different places.');
  if (a.variable_key !== b.variable_key) return result('semantic_mismatch', 'These claims report different properties.');
  if (a.scope_key !== b.scope_key) return result('spatial_mismatch', 'These claims concern different parts or directions of the place.');
  if (a.unit_key !== b.unit_key) return result('unresolved', 'The reported units differ; no conversion rule has been applied.');
  const aStart = when(a.observed_start), aEnd = when(a.observed_end);
  const bStart = when(b.observed_start), bEnd = when(b.observed_end);
  if ([aStart,aEnd,bStart,bEnd].some(x => x === null || !Number.isFinite(x)))
    return result('unresolved', 'At least one observation interval is unknown.');
  const overlaps = aStart <= bEnd && bStart <= aEnd;
  if (value(a) === value(b)) return result('compatible', overlaps
    ? 'The reported values match for overlapping observation periods.'
    : 'The reported values match, but refer to different observation periods.');
  if (a.value_num !== null || b.value_num !== null) return result('numerical_discrepancy',
    overlaps ? 'Numeric reports differ during overlapping periods; no property-specific tolerance is configured.'
      : 'Numeric reports differ at different times; this may reflect a change, not an error.');
  return overlaps
    ? result('direct_contradiction', 'The same property and scope have different values for overlapping observation periods.')
    : result('possible_state_change', 'The values differ, but the observation periods do not overlap. Conditions may have changed.');
}

/** Ranked-list fusion keeps lexical and semantic scores on their own incomparable scales. */
export function fuseResults(lexical, semantic, limit = 30, excludeClaimId = null, provenance = []) {
  const rows = new Map();
  for (const [kind, list] of [['provenance', provenance], ['lexical', lexical], ['semantic', semantic]]) {
    list.forEach((row, index) => {
      if (row.claim_id === excludeClaimId) return;
      const existing = rows.get(row.claim_id) ?? { ...row, matched_by: [], rank_score: 0 };
      existing.matched_by.push(kind);
      existing.rank_score += (kind==='provenance'?2:1) / (60 + index + 1);
      rows.set(row.claim_id, existing);
    });
  }
  return [...rows.values()].sort((a,b) => b.rank_score-a.rank_score || b.claim_id-a.claim_id).slice(0,limit)
    .map(({ rank_score, ...row }) => row);
}
