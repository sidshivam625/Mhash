"""
Claim comparability and conflict classification engine.
Matches analysis.comparisons from 0005_trust_evidence.sql.
"""

from __future__ import annotations
from datetime import datetime, timedelta
from typing import List, Optional, Tuple, Dict, Any

from engine.models import Claim, Comparison, ComparisonClassification


def classify_comparison(
    claim_a: Claim,
    claim_b: Claim,
    rule_version: str = "rules-v1",
) -> Comparison:
    """
    Compares two claims and produces a classified Comparison.
    Enforces canonical ordering (claim_a_id < claim_b_id).
    
    Classifications match 0005_trust_evidence.sql:
    - 'compatible': assertions do not conflict (same value, or compatible properties like open + full).
    - 'direct_contradiction': overlapping applicable intervals with contradictory values on same entity/scope.
    - 'possible_state_change': same entity/property/scope, but non-overlapping observation intervals.
    - 'numerical_discrepancy': numeric values disagree beyond tolerance.
    - 'spatial_mismatch': different scopes (e.g., eastbound vs westbound).
    - 'semantic_mismatch': different properties compared inappropriately.
    - 'supersession': one claim explicitly supersedes another.
    """
    id_a = claim_a.claim_id or 0
    id_b = claim_b.claim_id or 0

    # Ensure canonical ordering: claim_a must have smaller id
    if id_a > id_b:
        claim_a, claim_b = claim_b, claim_a
        id_a, id_b = id_b, id_a

    # 1. Check entity match
    if claim_a.entity_key != claim_b.entity_key:
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.SPATIAL_MISMATCH.value,
            reason=f"Different entities: '{claim_a.entity_key}' vs '{claim_b.entity_key}'",
            rule_version=rule_version,
        )

    # 2. Check variable match (Semantic Comparability)
    if claim_a.variable_key != claim_b.variable_key:
        # Example from handoff: shelter operational status 'open' and capacity '0' are compatible properties
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.COMPATIBLE.value,
            reason=(
                f"Different properties on entity '{claim_a.entity_key}': "
                f"'{claim_a.variable_key}' and '{claim_b.variable_key}' describe separate aspects"
            ),
            rule_version=rule_version,
        )

    # 3. Check scope match (Spatial / Directional Comparability)
    if claim_a.scope_key != claim_b.scope_key:
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.SPATIAL_MISMATCH.value,
            reason=(
                f"Different scopes for '{claim_a.variable_key}': "
                f"'{claim_a.scope_key}' vs '{claim_b.scope_key}'"
            ),
            rule_version=rule_version,
        )

    # 4. Values match exactly -> compatible
    if claim_a.value_text == claim_b.value_text and claim_a.value_num == claim_b.value_num:
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.COMPATIBLE.value,
            reason=f"Claims agree on value '{claim_a.value}' for property '{claim_a.variable_key}'",
            rule_version=rule_version,
        )

    # 5. Continuous / Count Numerical Discrepancy
    if claim_a.value_num is not None and claim_b.value_num is not None:
        delta = abs(claim_a.value_num - claim_b.value_num)
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.NUMERICAL_DISCREPANCY.value,
            reason=(
                f"Numerical discrepancy for '{claim_a.variable_key}': {claim_a.value_num} vs "
                f"{claim_b.value_num} (delta: {delta:.2f} {claim_a.unit_key or ''})"
            ),
            rule_version=rule_version,
        )

    # 6. Categorical Disagreement: Check Temporal Overlap vs State Change
    obs_a_start = claim_a.observed_start or claim_a.observed_end
    obs_a_end = claim_a.observed_end or claim_a.observed_start
    obs_b_start = claim_b.observed_start or claim_b.observed_end
    obs_b_end = claim_b.observed_end or claim_b.observed_start

    # If timestamps are unknown or exact overlap exists
    if obs_a_end is None or obs_b_start is None or obs_a_start is None or obs_b_end is None:
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.DIRECT_CONTRADICTION.value,
            reason=(
                f"Contradictory values '{claim_a.value_text}' vs '{claim_b.value_text}' "
                f"with indeterminate observation interval"
            ),
            rule_version=rule_version,
        )

    # Check temporal intervals
    # Overlap condition: start_a <= end_b and start_b <= end_a
    is_overlapping = (obs_a_start <= obs_b_end) and (obs_b_start <= obs_a_end)

    if is_overlapping and (obs_a_end == obs_b_end):
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.DIRECT_CONTRADICTION.value,
            reason=(
                f"Direct contradiction at {obs_a_end.isoformat()}: "
                f"'{claim_a.value_text}' vs '{claim_b.value_text}' for {claim_a.entity_key} ({claim_a.scope_key})"
            ),
            rule_version=rule_version,
        )

    # If observation intervals are separated in time (e.g. 10:00 vs 10:25)
    time_diff = abs((obs_b_end - obs_a_end).total_seconds())
    if time_diff > 300:  # More than 5 minutes apart
        earlier, later = (claim_a, claim_b) if obs_a_end < obs_b_end else (claim_b, claim_a)
        return Comparison(
            claim_a_id=id_a,
            claim_b_id=id_b,
            classification=ComparisonClassification.POSSIBLE_STATE_CHANGE.value,
            reason=(
                f"Possible state change: '{earlier.value_text}' observed at {earlier.observed_end.isoformat()}, "
                f"followed by '{later.value_text}' observed at {later.observed_end.isoformat()} "
                f"({time_diff / 60:.1f} min later)"
            ),
            rule_version=rule_version,
        )

    # Narrow time window with opposing values -> Direct contradiction
    return Comparison(
        claim_a_id=id_a,
        claim_b_id=id_b,
        classification=ComparisonClassification.DIRECT_CONTRADICTION.value,
        reason=(
            f"Direct contradiction across concurrent observation window: "
            f"'{claim_a.value_text}' vs '{claim_b.value_text}'"
        ),
        rule_version=rule_version,
    )


def compare_all_claims(
    claims: List[Claim],
    rule_version: str = "rules-v1",
) -> List[Comparison]:
    """
    Compares all unique pairs of claims in the list.
    """
    comparisons: List[Comparison] = []
    n = len(claims)
    for i in range(n):
        for j in range(i + 1, n):
            comparisons.append(classify_comparison(claims[i], claims[j], rule_version=rule_version))
    return comparisons
