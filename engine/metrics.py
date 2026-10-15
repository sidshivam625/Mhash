"""
Evaluation metrics for baseline reliability models (Objective 5).
Includes:
- Brier score
- Log loss (binary cross-entropy)
- Reliability diagram and Expected Calibration Error (ECE)
- Sample count tracking (total, labeled, missing/unknown)
- Skill vs persistence score (negative skill preserved)
"""

from __future__ import annotations
import math
from dataclasses import dataclass, field, asdict
from typing import Any, Dict, List, Optional, Tuple, Sequence


@dataclass
class CalibrationBin:
    """A single bin in a reliability diagram."""
    bin_index: int
    lower_bound: float
    upper_bound: float
    count: int
    mean_prediction: Optional[float]
    empirical_accuracy: Optional[float]
    calibration_gap: Optional[float]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class ModelMetrics:
    """
    Summary of evaluation metrics for a model on a dataset/split.
    Conforms to the ml.model_metrics table structure (0009_ml.sql).
    """
    model_family: str
    model_version: str
    horizon_seconds: int
    split: str = "test"
    regime: str = "all"
    sample_count_total: int = 0
    sample_count_labeled: int = 0
    sample_count_missing: int = 0
    brier_score: Optional[float] = None
    log_loss: Optional[float] = None
    expected_calibration_error: Optional[float] = None
    maximum_calibration_error: Optional[float] = None
    brier_skill_vs_persistence: Optional[float] = None
    log_loss_skill_vs_persistence: Optional[float] = None
    calibration_bins: List[CalibrationBin] = field(default_factory=list)
    baseline_run_key: Optional[str] = None
    note: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["calibration_bins"] = [b.to_dict() for b in self.calibration_bins]
        return d


def calculate_brier_score(
    y_true: Sequence[int],
    y_prob: Sequence[float],
) -> float:
    """
    Calculates the Brier score: mean squared error between probability and binary label.
    Range [0, 1]. Lower is better.
    """
    if len(y_true) != len(y_prob):
        raise ValueError("y_true and y_prob must have identical lengths")
    if len(y_true) == 0:
        raise ValueError("Cannot calculate Brier score on empty inputs")

    total = sum((p - y) ** 2 for y, p in zip(y_true, y_prob))
    return total / len(y_true)


def calculate_log_loss(
    y_true: Sequence[int],
    y_prob: Sequence[float],
    eps: float = 1e-15,
) -> float:
    """
    Calculates binary cross-entropy (log loss).
    Probabilities are clipped to [eps, 1 - eps] to prevent log(0).
    Lower is better.
    """
    if len(y_true) != len(y_prob):
        raise ValueError("y_true and y_prob must have identical lengths")
    if len(y_true) == 0:
        raise ValueError("Cannot calculate log loss on empty inputs")

    total = 0.0
    for y, p in zip(y_true, y_prob):
        p_clipped = max(eps, min(1.0 - eps, float(p)))
        if y == 1:
            total -= math.log(p_clipped)
        elif y == 0:
            total -= math.log(1.0 - p_clipped)
        else:
            raise ValueError(f"Invalid binary label {y}, expected 0 or 1")

    return total / len(y_true)


def calculate_calibration(
    y_true: Sequence[int],
    y_prob: Sequence[float],
    n_bins: int = 5,
) -> Tuple[float, float, List[CalibrationBin]]:
    """
    Computes calibration metrics:
    - Binned reliability curve
    - Expected Calibration Error (ECE)
    - Maximum Calibration Error (MCE)
    """
    if len(y_true) != len(y_prob):
        raise ValueError("y_true and y_prob must have identical lengths")
    if len(y_true) == 0:
        return 0.0, 0.0, []
    if n_bins <= 0:
        raise ValueError("n_bins must be positive")

    n = len(y_true)
    bin_size = 1.0 / n_bins
    bins: List[CalibrationBin] = []
    ece = 0.0
    mce = 0.0

    for i in range(n_bins):
        lower = i * bin_size
        upper = (i + 1) * bin_size if i < n_bins - 1 else 1.000001

        indices = [idx for idx, p in enumerate(y_prob) if lower <= p < upper or (i == n_bins - 1 and p == 1.0)]
        count = len(indices)

        if count == 0:
            bins.append(
                CalibrationBin(
                    bin_index=i,
                    lower_bound=round(lower, 4),
                    upper_bound=round(min(1.0, (i + 1) * bin_size), 4),
                    count=0,
                    mean_prediction=None,
                    empirical_accuracy=None,
                    calibration_gap=None,
                )
            )
            continue

        mean_p = sum(y_prob[idx] for idx in indices) / count
        mean_y = sum(y_true[idx] for idx in indices) / count
        gap = abs(mean_p - mean_y)

        ece += (count / n) * gap
        mce = max(mce, gap)

        bins.append(
            CalibrationBin(
                bin_index=i,
                lower_bound=round(lower, 4),
                upper_bound=round(min(1.0, (i + 1) * bin_size), 4),
                count=count,
                mean_prediction=round(mean_p, 4),
                empirical_accuracy=round(mean_y, 4),
                calibration_gap=round(gap, 4),
            )
        )

    return ece, mce, bins


def calculate_skill_score(
    metric_candidate: float,
    metric_baseline: float,
) -> float:
    """
    Computes skill score relative to a baseline:
        Skill = 1 - (metric_candidate / metric_baseline)
    Negative skill is preserved (honest reporting of worse performance).
    If metric_baseline is 0 (perfect baseline), skill is 0 if candidate is 0 else -inf.
    """
    if metric_baseline == 0.0:
        return 0.0 if metric_candidate == 0.0 else float("-inf")
    return 1.0 - (metric_candidate / metric_baseline)


def evaluate_predictions(
    y_true: Sequence[Optional[int]],
    y_prob: Sequence[float],
    model_family: str,
    model_version: str,
    horizon_seconds: int,
    baseline_brier: Optional[float] = None,
    baseline_log_loss: Optional[float] = None,
    baseline_run_key: Optional[str] = None,
    n_bins: int = 5,
    split: str = "test",
    regime: str = "all",
    note: Optional[str] = None,
) -> ModelMetrics:
    """
    Filters out missing labels (None) and evaluates labeled predictions.
    Treats unknown outcomes as missing labels, never as false.
    """
    if len(y_true) != len(y_prob):
        raise ValueError("y_true and y_prob must have identical lengths")

    total_count = len(y_true)
    labeled_pairs = [(y, p) for y, p in zip(y_true, y_prob) if y is not None]
    missing_count = total_count - len(labeled_pairs)

    if not labeled_pairs:
        return ModelMetrics(
            model_family=model_family,
            model_version=model_version,
            horizon_seconds=horizon_seconds,
            split=split,
            regime=regime,
            sample_count_total=total_count,
            sample_count_labeled=0,
            sample_count_missing=missing_count,
            baseline_run_key=baseline_run_key,
            note=note or "No labeled outcomes available for evaluation",
        )

    eval_y = [p[0] for p in labeled_pairs]
    eval_p = [p[1] for p in labeled_pairs]

    bs = calculate_brier_score(eval_y, eval_p)
    ll = calculate_log_loss(eval_y, eval_p)
    ece, mce, bins = calculate_calibration(eval_y, eval_p, n_bins=n_bins)

    brier_skill = None
    if baseline_brier is not None:
        brier_skill = calculate_skill_score(bs, baseline_brier)

    ll_skill = None
    if baseline_log_loss is not None:
        ll_skill = calculate_skill_score(ll, baseline_log_loss)

    return ModelMetrics(
        model_family=model_family,
        model_version=model_version,
        horizon_seconds=horizon_seconds,
        split=split,
        regime=regime,
        sample_count_total=total_count,
        sample_count_labeled=len(eval_y),
        sample_count_missing=missing_count,
        brier_score=round(bs, 6),
        log_loss=round(ll, 6),
        expected_calibration_error=round(ece, 6),
        maximum_calibration_error=round(mce, 6),
        brier_skill_vs_persistence=round(brier_skill, 6) if brier_skill is not None else None,
        log_loss_skill_vs_persistence=round(ll_skill, 6) if ll_skill is not None else None,
        calibration_bins=bins,
        baseline_run_key=baseline_run_key,
        note=note,
    )
