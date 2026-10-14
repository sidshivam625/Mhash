"""
Canonical data models and value validation for MHash (Disaster Information Trust System).
Matches the ref.* and core.* relational schemas defined in db/migrations/.
Uses standard library dataclasses for zero external dependencies.
"""

from __future__ import annotations
from dataclasses import dataclass, field, asdict
from datetime import datetime, timedelta, timezone
from enum import Enum
import math
from typing import Optional, List, Dict, Any, Union


# -----------------------------------------------------------------------------
# Reference Registries and Vocabularies
# -----------------------------------------------------------------------------

class ValueKind(str, Enum):
    CONTINUOUS = "continuous"
    COUNT = "count"
    CATEGORICAL = "categorical"


class ClaimKind(str, Enum):
    OBSERVATION = "observation"
    ESTIMATE = "estimate"
    FORECAST = "forecast"
    OFFICIAL_INSTRUCTION = "official_instruction"
    UNRESOLVED_REPORT = "unresolved_report"


class ReviewState(str, Enum):
    NOT_REQUIRED = "not_required"
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"


class ComparisonClassification(str, Enum):
    COMPATIBLE = "compatible"
    DIRECT_CONTRADICTION = "direct_contradiction"
    POSSIBLE_STATE_CHANGE = "possible_state_change"
    NUMERICAL_DISCREPANCY = "numerical_discrepancy"
    SPATIAL_MISMATCH = "spatial_mismatch"
    SEMANTIC_MISMATCH = "semantic_mismatch"
    SUPERSESSION = "supersession"
    UNRESOLVED = "unresolved"


class TaskStatus(str, Enum):
    OPEN = "open"
    ASSIGNED = "assigned"
    RESOLVED_BY_EVIDENCE = "resolved_by_evidence"
    SUPERSEDED = "superseded"
    CANCELLED = "cancelled"


@dataclass(frozen=True)
class VariableDef:
    key: str
    display_name: str
    value_kind: ValueKind
    dimension: Optional[str] = None
    canonical_unit: Optional[str] = None
    allowed_values: Optional[List[str]] = None
    valid_min: Optional[float] = None
    valid_max: Optional[float] = None
    causal_policy: str = "causal_ok"


# Canonical variables defined in ref.variables (0001_base.sql)
VARIABLE_REGISTRY: Dict[str, VariableDef] = {
    "water_column_height": VariableDef(
        key="water_column_height",
        display_name="Water column height above sensor",
        value_kind=ValueKind.CONTINUOUS,
        dimension="length",
        canonical_unit="m",
        valid_min=0.0,
        valid_max=20000.0,
    ),
    "gauge_height": VariableDef(
        key="gauge_height",
        display_name="River gauge height",
        value_kind=ValueKind.CONTINUOUS,
        dimension="length",
        canonical_unit="m",
    ),
    "river_trend": VariableDef(
        key="river_trend",
        display_name="River trend",
        value_kind=ValueKind.CATEGORICAL,
        allowed_values=["rising", "steady", "falling"],
    ),
    "accessibility": VariableDef(
        key="accessibility",
        display_name="Accessibility (roads)",
        value_kind=ValueKind.CATEGORICAL,
        allowed_values=["open", "restricted", "blocked"],
    ),
    "operational_status": VariableDef(
        key="operational_status",
        display_name="Operational status",
        value_kind=ValueKind.CATEGORICAL,
        allowed_values=["open", "closed", "full_intake_paused"],
    ),
    "capacity_remaining": VariableDef(
        key="capacity_remaining",
        display_name="Remaining capacity",
        value_kind=ValueKind.COUNT,
        dimension="count",
        canonical_unit="count",
        valid_min=0.0,
        valid_max=1000000.0,
    ),
    "warning_lifecycle": VariableDef(
        key="warning_lifecycle",
        display_name="Warning lifecycle state",
        value_kind=ValueKind.CATEGORICAL,
        allowed_values=["issued", "updated", "cancelled", "expired"],
    ),
    "access_to_shelter": VariableDef(
        key="access_to_shelter",
        display_name="Access to shelter (decision)",
        value_kind=ValueKind.CATEGORICAL,
        allowed_values=["supported", "needs_reconfirmation", "unsupported", "unknown"],
    ),
}

# Dimension map for unit checking
UNIT_DIMENSIONS: Dict[str, str] = {
    "m": "length",
    "cm": "length",
    "mm": "length",
    "ft": "length",
    "count": "count",
    "percent": "ratio",
    "deg_c": "temperature",
    "m3_s": "discharge",
}


# -----------------------------------------------------------------------------
# Value Validation (ref.check_value in 0004_records.sql)
# -----------------------------------------------------------------------------

def validate_value(
    variable_key: str,
    value_num: Optional[float],
    value_text: Optional[str],
    unit_key: Optional[str] = None,
) -> None:
    """
    Python equivalent of ref.check_value():
    - Ensures exactly one of value_num / value_text is non-null.
    - Categorical variables require allowed text and no unit.
    - Numeric variables require finite value_num and matching unit dimension.
    """
    vdef = VARIABLE_REGISTRY.get(variable_key)
    if vdef is None:
        raise ValueError(f"Unknown variable: '{variable_key}'")

    has_num = value_num is not None
    has_text = value_text is not None

    if has_num == has_text:
        raise ValueError(
            f"Exactly one of value_num or value_text must be provided for variable '{variable_key}'"
        )

    if vdef.value_kind == ValueKind.CATEGORICAL:
        if value_text is None or (vdef.allowed_values and value_text not in vdef.allowed_values):
            raise ValueError(
                f"Value '{value_text}' is not allowed for categorical variable '{variable_key}'. "
                f"Allowed: {vdef.allowed_values}"
            )
        if unit_key is not None:
            raise ValueError(
                f"Categorical variable '{variable_key}' cannot have a unit"
            )
    else:
        assert value_num is not None
        if not math.isfinite(value_num):
            raise ValueError(
                f"Non-finite value '{value_num}' for numeric variable '{variable_key}'"
            )
        if vdef.valid_min is not None and value_num < vdef.valid_min:
            raise ValueError(
                f"Value {value_num} for '{variable_key}' is below valid minimum {vdef.valid_min}"
            )
        if vdef.valid_max is not None and value_num > vdef.valid_max:
            raise ValueError(
                f"Value {value_num} for '{variable_key}' exceeds valid maximum {vdef.valid_max}"
            )
        if vdef.canonical_unit is not None:
            if unit_key is None:
                raise ValueError(
                    f"Variable '{variable_key}' requires a unit (canonical: '{vdef.canonical_unit}')"
                )
            unit_dim = UNIT_DIMENSIONS.get(unit_key)
            if unit_dim != vdef.dimension:
                raise ValueError(
                    f"Unit '{unit_key}' dimension ({unit_dim}) does not match variable dimension ({vdef.dimension})"
                )


# -----------------------------------------------------------------------------
# Canonical Domain Entities
# -----------------------------------------------------------------------------

@dataclass
class Claim:
    """
    Assertion about an (entity, variable, scope), linked to a record.
    Matches analysis.claims (0005_trust_evidence.sql).
    """
    entity_key: str
    variable_key: str
    claim_id: Optional[int] = None
    record_id: Optional[int] = None
    scope_key: str = ""
    claim_kind: str = ClaimKind.OBSERVATION.value
    value_text: Optional[str] = None
    value_num: Optional[float] = None
    unit_key: Optional[str] = None
    observed_start: Optional[datetime] = None
    observed_end: Optional[datetime] = None
    observed_time_quality: str = "exact"
    scenario_received_at: Optional[datetime] = None
    declared_origin_key: Optional[str] = None
    verified_origin_id: Optional[int] = None
    review_state: str = ReviewState.NOT_REQUIRED.value

    def __post_init__(self):
        # Validate values using the canonical rules
        validate_value(self.variable_key, self.value_num, self.value_text, self.unit_key)

    @property
    def value(self) -> Union[str, float]:
        return self.value_text if self.value_text is not None else self.value_num

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        for k in ("observed_start", "observed_end", "scenario_received_at"):
            if d[k] is not None and isinstance(d[k], datetime):
                d[k] = d[k].isoformat()
        return d


@dataclass
class Comparison:
    """
    Persisted comparison result between two claims.
    Matches analysis.comparisons (0005_trust_evidence.sql).
    """
    claim_a_id: int
    claim_b_id: int
    classification: str
    reason: str
    rule_version: str = "rules-v1"
    comparison_id: Optional[int] = None
    computed_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    def __post_init__(self):
        valid_classes = [c.value for c in ComparisonClassification]
        if self.classification not in valid_classes:
            raise ValueError(
                f"Invalid comparison classification '{self.classification}'. Allowed: {valid_classes}"
            )
        # Canonical order: claim_a_id < claim_b_id
        if self.claim_a_id >= self.claim_b_id:
            raise ValueError("claim_a_id must be strictly less than claim_b_id")

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        if isinstance(d["computed_at"], datetime):
            d["computed_at"] = d["computed_at"].isoformat()
        return d


@dataclass
class AssessmentVersion:
    """
    Versioned assessment of an entity property as of a specific cutoff.
    Matches analysis.assessment_versions (0007_trust_assessment.sql).
    """
    entity_key: str
    variable_key: str
    evaluated_at: datetime
    evidence_cutoff: datetime
    rule_version: str = "rules-v1"
    run_mode: str = "synthetic_scenario"
    knowledge_basis: str = "scenario_clock"
    assessment_id: Optional[int] = None
    input_hash: str = ""
    observation_age: Optional[timedelta] = None
    observation_age_seconds: Optional[float] = None
    delivery_delay: Optional[timedelta] = None
    delivery_delay_seconds: Optional[float] = None
    time_since_receipt: Optional[timedelta] = None
    verified_origin_count: int = 0
    unverified_claim_count: int = 0
    flags: List[str] = field(default_factory=list)
    reason_codes: List[str] = field(default_factory=list)
    latest_received_claim_id: Optional[int] = None
    latest_accepted_claim_id: Optional[int] = None
    accepted_value_text: Optional[str] = None
    accepted_value_num: Optional[float] = None
    evidence_claim_ids: List[int] = field(default_factory=list)
    uncertainty: Dict[str, Any] = field(default_factory=dict)
    probability_current_state: Optional[float] = None
    calibration_status: str = "not_applicable_rule_assessment"

    def __post_init__(self):
        # Derive seconds if timedelta is provided
        if self.observation_age is not None and self.observation_age_seconds is None:
            self.observation_age_seconds = self.observation_age.total_seconds()
        if self.delivery_delay is not None and self.delivery_delay_seconds is None:
            self.delivery_delay_seconds = self.delivery_delay.total_seconds()

        # Constraints from 0007_trust_assessment.sql:
        # A probability requires calibrated status and must be in [0, 1]
        if self.probability_current_state is not None:
            if not (0.0 <= self.probability_current_state <= 1.0):
                raise ValueError("probability_current_state must be within [0, 1]")
            if self.calibration_status != "calibrated":
                raise ValueError("probability_current_state requires calibration_status='calibrated'")

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        for k in ("evaluated_at", "evidence_cutoff"):
            if d[k] is not None and isinstance(d[k], datetime):
                d[k] = d[k].isoformat()
        for k in ("observation_age", "delivery_delay", "time_since_receipt"):
            if d[k] is not None and isinstance(d[k], timedelta):
                d[k] = str(d[k])
        return d


@dataclass
class VerificationTask:
    """
    Verification action item for responders or reviewers.
    Matches analysis.verification_tasks (0008_trust_workflow.sql).
    """
    task_key: str
    dedupe_key: str
    entity_key: str
    variable_key: str
    required_observation: str
    task_id: Optional[int] = None
    run_mode: str = "synthetic_scenario"
    priority_policy: str = "decision_impact_v1"
    priority_rank: int = 1
    reason_codes: List[str] = field(default_factory=list)
    desired_observation_after: Optional[datetime] = None
    status: str = TaskStatus.OPEN.value
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    def __post_init__(self):
        valid_statuses = [s.value for s in TaskStatus]
        if self.status not in valid_statuses:
            raise ValueError(f"Invalid task status '{self.status}'. Allowed: {valid_statuses}")

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        for k in ("desired_observation_after", "created_at"):
            if d[k] is not None and isinstance(d[k], datetime):
                d[k] = d[k].isoformat()
        return d
