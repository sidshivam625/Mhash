"""
MHash Core Assessment & Reliability Engine.
"""

from engine.models import (
    Claim,
    Comparison,
    AssessmentVersion,
    VerificationTask,
    VARIABLE_REGISTRY,
    validate_value,
    ComparisonClassification,
    ReviewState,
    ClaimKind,
    TaskStatus,
)
from engine.freshness import (
    FreshnessRule,
    FreshnessResult,
    compute_freshness,
    DEFAULT_FRESHNESS_RULES,
)
from engine.conflicts import (
    classify_comparison,
    compare_all_claims,
)
from engine.graph import (
    DependencyGraph,
    build_scenario_graph,
)
from engine.tasks import (
    TaskManager,
)

__all__ = [
    "Claim",
    "Comparison",
    "AssessmentVersion",
    "VerificationTask",
    "VARIABLE_REGISTRY",
    "validate_value",
    "ComparisonClassification",
    "ReviewState",
    "ClaimKind",
    "TaskStatus",
    "FreshnessRule",
    "FreshnessResult",
    "compute_freshness",
    "DEFAULT_FRESHNESS_RULES",
    "classify_comparison",
    "compare_all_claims",
    "DependencyGraph",
    "build_scenario_graph",
    "TaskManager",
]
