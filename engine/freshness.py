"""
Freshness and provenance evaluation engine.
Implements the exact logic of PostgreSQL analysis.latest_observation()
and analysis.freshness_rules from 0007_trust_assessment.sql and 0008_trust_workflow.sql.
"""

from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import List, Optional, Dict, Tuple, Any

from engine.models import Claim, ReviewState


@dataclass
class FreshnessRule:
    """
    Freshness rule configuring maximum allowed age for a variable.
    Matches analysis.freshness_rules (0007_trust_assessment.sql).
    """
    variable_key: str
    max_age_seconds: int
    threshold_basis: str = "expert_assumption"
    entity_type: Optional[str] = None
    rule_version: str = "rules-v1"
    notes: Optional[str] = None

    def __post_init__(self):
        valid_bases = ("product_rule", "expert_assumption", "calibrated_estimate")
        if self.threshold_basis not in valid_bases:
            raise ValueError(
                f"Invalid threshold_basis '{self.threshold_basis}'. Allowed: {valid_bases}"
            )
        if self.max_age_seconds <= 0:
            raise ValueError("max_age_seconds must be positive")


# Default rules matching the synthetic scenario in db/tests/40_assessment.sql
DEFAULT_FRESHNESS_RULES: Dict[str, FreshnessRule] = {
    "accessibility": FreshnessRule(
        variable_key="accessibility",
        max_age_seconds=900,  # 15 minutes
        threshold_basis="expert_assumption",
        entity_type="road",
        notes="Road access in a rising-river scenario",
    ),
    "capacity_remaining": FreshnessRule(
        variable_key="capacity_remaining",
        max_age_seconds=600,  # 10 minutes
        threshold_basis="expert_assumption",
        entity_type="shelter",
        notes="Capacity changes faster than location",
    ),
    "river_trend": FreshnessRule(
        variable_key="river_trend",
        max_age_seconds=1800,  # 30 minutes
        threshold_basis="expert_assumption",
        entity_type="station",
    ),
    "gauge_height": FreshnessRule(
        variable_key="gauge_height",
        max_age_seconds=1800,  # 30 minutes
        threshold_basis="expert_assumption",
        entity_type="station",
    ),
}


@dataclass
class FreshnessResult:
    """
    Result of evaluating freshness and provenance for an entity property at a cutoff.
    Matches the return table of analysis.latest_observation().
    """
    entity_key: str
    variable_key: str
    scope_key: str
    cutoff: datetime
    latest_received_claim: Optional[Claim] = None
    latest_accepted_claim: Optional[Claim] = None
    observation_age: Optional[timedelta] = None
    delivery_delay: Optional[timedelta] = None
    time_since_receipt: Optional[timedelta] = None
    verified_origin_count: int = 0
    unverified_claim_count: int = 0
    flags: List[str] = field(default_factory=list)
    reason_codes: List[str] = field(default_factory=list)

    @property
    def latest_received_claim_id(self) -> Optional[int]:
        return self.latest_received_claim.claim_id if self.latest_received_claim else None

    @property
    def latest_accepted_claim_id(self) -> Optional[int]:
        return self.latest_accepted_claim.claim_id if self.latest_accepted_claim else None

    @property
    def accepted_value_text(self) -> Optional[str]:
        return self.latest_accepted_claim.value_text if self.latest_accepted_claim else None

    @property
    def accepted_value_num(self) -> Optional[float]:
        return self.latest_accepted_claim.value_num if self.latest_accepted_claim else None

    @property
    def accepted_observed_end(self) -> Optional[datetime]:
        return self.latest_accepted_claim.observed_end if self.latest_accepted_claim else None

    @property
    def latest_received_observed_end(self) -> Optional[datetime]:
        return self.latest_received_claim.observed_end if self.latest_received_claim else None

    @property
    def observation_age_seconds(self) -> Optional[float]:
        return self.observation_age.total_seconds() if self.observation_age else None

    @property
    def delivery_delay_seconds(self) -> Optional[float]:
        return self.delivery_delay.total_seconds() if self.delivery_delay else None

    @property
    def time_since_receipt_seconds(self) -> Optional[float]:
        return self.time_since_receipt.total_seconds() if self.time_since_receipt else None


def is_claim_known_at(
    claim: Claim,
    cutoff: datetime,
    mode: str = "synthetic_scenario",
) -> bool:
    """
    Determines if a claim was known to the system at or before cutoff.
    Matches core.records_known_at() and analysis.latest_observation():
    - In scenario_clock / synthetic_scenario: claim is known if scenario_received_at <= cutoff.
    - An unknown receipt time or future receipt is not known.
    """
    receipt_time = claim.scenario_received_at
    if receipt_time is None:
        return False
    return receipt_time <= cutoff


def compute_freshness(
    claims: List[Claim],
    entity_key: str,
    variable_key: str,
    cutoff: datetime,
    scope_key: str = "",
    mode: str = "synthetic_scenario",
    rules: Optional[Dict[str, FreshnessRule]] = None,
    entity_type: Optional[str] = None,
) -> FreshnessResult:
    """
    Computes freshness, delivery delay, and provenance origin counts for an entity property.
    Direct implementation of SQL analysis.latest_observation().

    Key invariants enforced:
    1. A newly received observation can already be old on receipt (age on receipt = delivery_delay).
    2. An older observation delivered later NEVER displaces a newer observation.
    3. Multiple republished copies of the same observation DO NOT refresh age or add independent origins.
    4. Unreviewed claims become latest_received, but do NOT become latest_accepted until accepted.
    """
    if rules is None:
        rules = DEFAULT_FRESHNESS_RULES

    # 1. Filter claims for matching entity, variable, scope
    matching_claims: List[Claim] = [
        c for c in claims
        if c.entity_key == entity_key
        and c.variable_key == variable_key
        and c.scope_key == scope_key
        and c.observed_end is not None
        and is_claim_known_at(c, cutoff, mode)
    ]

    if not matching_claims:
        # No known claims at this cutoff
        res = FreshnessResult(
            entity_key=entity_key,
            variable_key=variable_key,
            scope_key=scope_key,
            cutoff=cutoff,
            reason_codes=["NO_OBSERVATION"],
        )
        return res

    # 2. Latest received: review_state != 'rejected', ordered by observed_end DESC, claim_id DESC
    received_candidates = [
        c for c in matching_claims
        if c.review_state != ReviewState.REJECTED.value
    ]
    latest_received = (
        max(received_candidates, key=lambda c: (c.observed_end, c.claim_id or 0))
        if received_candidates
        else None
    )

    # 3. Latest accepted: review_state in ('accepted', 'not_required'), ordered by observed_end DESC, claim_id DESC
    accepted_candidates = [
        c for c in matching_claims
        if c.review_state in (ReviewState.ACCEPTED.value, ReviewState.NOT_REQUIRED.value)
    ]
    latest_accepted = (
        max(accepted_candidates, key=lambda c: (c.observed_end, c.claim_id or 0))
        if accepted_candidates
        else None
    )

    # 4. Compute timing metrics and origin counts if an accepted claim exists
    observation_age: Optional[timedelta] = None
    delivery_delay: Optional[timedelta] = None
    time_since_receipt: Optional[timedelta] = None
    verified_origin_count = 0
    unverified_claim_count = 0
    flags: List[str] = []
    reason_codes: List[str] = []

    if latest_accepted is not None:
        assert latest_accepted.observed_end is not None
        assert latest_accepted.scenario_received_at is not None

        # Age at cutoff
        observation_age = cutoff - latest_accepted.observed_end
        # Delivery delay is a fixed property of this delivery
        delivery_delay = latest_accepted.scenario_received_at - latest_accepted.observed_end
        # Time since system received this version
        time_since_receipt = cutoff - latest_accepted.scenario_received_at

        # Calculate origin counts among eligible accepted claims with the SAME observation time and value
        same_observation_claims = [
            c for c in accepted_candidates
            if c.observed_end == latest_accepted.observed_end
            and c.value_text == latest_accepted.value_text
            and c.value_num == latest_accepted.value_num
        ]

        # Distinct verified origins
        verified_origin_ids = {
            c.verified_origin_id
            for c in same_observation_claims
            if c.verified_origin_id is not None
        }
        verified_origin_count = len(verified_origin_ids)

        # Unverified claims (claims where verified_origin_id is None, e.g. unverified news copies)
        unverified_claim_count = sum(
            1 for c in same_observation_claims if c.verified_origin_id is None
        )

        # Provenance reason codes
        if verified_origin_count == 1 and unverified_claim_count > 0:
            reason_codes.append("SINGLE_ORIGIN_ONLY")

        # Check freshness rule threshold
        rule = rules.get(variable_key)
        if rule is not None:
            if observation_age.total_seconds() > rule.max_age_seconds:
                flags.append("needs_reconfirmation")
                reason_codes.append("OBSERVATION_AGE_EXCEEDS_RULE")

    # If an unreviewed claim exists that is newer than latest_accepted
    if (
        latest_received is not None
        and latest_accepted is not None
        and latest_received.claim_id != latest_accepted.claim_id
        and latest_received.observed_end is not None
        and latest_accepted.observed_end is not None
        and latest_received.observed_end > latest_accepted.observed_end
    ):
        flags.append("has_unreviewed_report")
        reason_codes.append("UNREVIEWED_REPORT_PRESENT")

    return FreshnessResult(
        entity_key=entity_key,
        variable_key=variable_key,
        scope_key=scope_key,
        cutoff=cutoff,
        latest_received_claim=latest_received,
        latest_accepted_claim=latest_accepted,
        observation_age=observation_age,
        delivery_delay=delivery_delay,
        time_since_receipt=time_since_receipt,
        verified_origin_count=verified_origin_count,
        unverified_claim_count=unverified_claim_count,
        flags=flags,
        reason_codes=reason_codes,
    )
