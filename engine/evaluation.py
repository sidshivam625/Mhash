"""
Evaluation Pipeline for Baseline Reliability Assessment Models (Objective 5).
Coordinates prediction generation, ground-truth alignment, missingness handling,
and comparative metric calculation across 15, 30, and 60-minute horizons.

Treats unknown outcomes as missing labels, never as false.
Produces reproducible outputs conforming to the ml.* schema (0009_ml.sql).
All results using simulated truth are strictly labeled as synthetic.
"""

from __future__ import annotations
import json
import math
import random
from dataclasses import dataclass, field, asdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, Union

from engine.reliability_models import (
    BaseReliabilityModel,
    LastStatePersistenceModel,
    AgePersistenceModel,
    SourceAgeModel,
    TwoStateMarkovModel,
    ReliabilityPrediction,
)
from engine.metrics import (
    ModelMetrics,
    evaluate_predictions,
)


@dataclass
class EvaluationInstance:
    """
    A single evaluation instance pairing a reported condition with future ground truth.
    """
    instance_id: str
    entity_key: str
    variable_key: str
    reported_value: Any
    source_type: str
    observation_time: datetime
    forecast_origin_at: datetime
    horizon_seconds: int
    ground_truth_value: Optional[Any] = None
    target_matches_reality: Optional[int] = None
    is_synthetic: bool = True
    split: str = "test"
    metadata: Dict[str, Any] = field(default_factory=dict)

    def __post_init__(self):
        # Resolve target_matches_reality if ground_truth_value is provided
        if self.ground_truth_value is not None:
            self.target_matches_reality = 1 if self.ground_truth_value == self.reported_value else 0
        else:
            self.target_matches_reality = None

    @property
    def target_at(self) -> datetime:
        return datetime.fromtimestamp(
            self.forecast_origin_at.timestamp() + self.horizon_seconds, tz=timezone.utc
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "instance_id": self.instance_id,
            "entity_key": self.entity_key,
            "variable_key": self.variable_key,
            "reported_value": self.reported_value,
            "source_type": self.source_type,
            "observation_time": self.observation_time.isoformat(),
            "forecast_origin_at": self.forecast_origin_at.isoformat(),
            "target_at": self.target_at.isoformat(),
            "horizon_seconds": self.horizon_seconds,
            "ground_truth_value": self.ground_truth_value,
            "target_matches_reality": self.target_matches_reality,
            "is_synthetic": self.is_synthetic,
            "split": self.split,
            "metadata": self.metadata,
        }


@dataclass
class ModelComparisonResult:
    """
    Complete summary of a multi-model benchmark across horizons.
    """
    experiment_key: str
    run_mode: str
    knowledge_basis: str
    evaluation_time: datetime
    horizons_seconds: List[int]
    models: List[str]
    metrics_by_model: Dict[str, Dict[int, ModelMetrics]]
    predictions_count: int
    synthetic_notice: str = (
        "SYNTHETIC BENCHMARK: Evaluated against synthetic simulator ground truth. "
        "Not claimed as real-world Harvey validation without verified ground-truth labels."
    )

    def to_dict(self) -> Dict[str, Any]:
        metrics_dict: Dict[str, Dict[str, Any]] = {}
        for m_name, h_map in self.metrics_by_model.items():
            metrics_dict[m_name] = {str(h): m.to_dict() for h, m in h_map.items()}
        return {
            "experiment_key": self.experiment_key,
            "run_mode": self.run_mode,
            "knowledge_basis": self.knowledge_basis,
            "evaluation_time": self.evaluation_time.isoformat(),
            "horizons_seconds": self.horizons_seconds,
            "models": self.models,
            "metrics": metrics_dict,
            "predictions_count": self.predictions_count,
            "synthetic_notice": self.synthetic_notice,
        }

    def to_markdown_table(self) -> str:
        """
        Renders a clean GitHub-style Markdown table comparing all models.
        """
        lines = [
            f"### Baseline Reliability Model Evaluation ({self.experiment_key})",
            f"> [!NOTE]",
            f"> {self.synthetic_notice}",
            "",
            "| Model Family | Horizon | N (Labeled) | N (Missing) | Brier Score | Log Loss | ECE (Calib) | Skill vs Persistence |",
            "|---|---|---|---|---|---|---|---|",
        ]

        for model_name in sorted(self.metrics_by_model.keys()):
            h_map = self.metrics_by_model[model_name]
            for h in sorted(h_map.keys()):
                m = h_map[h]
                horizon_str = f"{h // 60}m ({h}s)"
                bs_str = f"{m.brier_score:.4f}" if m.brier_score is not None else "N/A"
                ll_str = f"{m.log_loss:.4f}" if m.log_loss is not None else "N/A"
                ece_str = f"{m.expected_calibration_error:.4f}" if m.expected_calibration_error is not None else "N/A"
                skill_str = (
                    f"{m.brier_skill_vs_persistence:+.4f}"
                    if m.brier_skill_vs_persistence is not None
                    else "baseline"
                )
                lines.append(
                    f"| `{model_name}` | {horizon_str} | {m.sample_count_labeled} | {m.sample_count_missing} | {bs_str} | {ll_str} | {ece_str} | {skill_str} |"
                )

        return "\n".join(lines)


class ReliabilityEvaluationPipeline:
    """
    Executes and benchmarks the four baseline models on given evaluation instances.
    """

    def __init__(
        self,
        experiment_key: str = "obj5_reliability_baselines",
        run_mode: str = "synthetic_scenario",
        knowledge_basis: str = "observation_time",
        models: Optional[Dict[str, BaseReliabilityModel]] = None,
    ):
        self.experiment_key = experiment_key
        self.run_mode = run_mode
        self.knowledge_basis = knowledge_basis

        if models is not None:
            self.models = models
        else:
            # Initialize the canonical four baseline models
            self.models = {
                "last_state_persistence": LastStatePersistenceModel(clip_eps=1e-6),
                "age_based_persistence": AgePersistenceModel(default_half_life_seconds=1800.0),
                "source_age_model": SourceAgeModel(default_half_life_seconds=1800.0, asymptotic_floor=0.50),
                "two_state_markov": TwoStateMarkovModel(rate_change=0.0003, rate_recovery=0.0001),
            }

    def run_evaluation(
        self,
        instances: List[EvaluationInstance],
        horizons_seconds: Optional[List[int]] = None,
        persistence_baseline_key: str = "last_state_persistence",
    ) -> ModelComparisonResult:
        """
        Runs predictions for all models across instances and computes comparative metrics.
        """
        if horizons_seconds is None:
            horizons_seconds = [900, 1800, 3600]

        eval_time = datetime.now(timezone.utc)
        metrics_by_model: Dict[str, Dict[int, ModelMetrics]] = {
            m_name: {} for m_name in self.models.keys()
        }

        # First evaluate the persistence baseline across all horizons to establish baseline scores
        baseline_model = self.models.get(persistence_baseline_key)
        baseline_brier_by_h: Dict[int, float] = {}
        baseline_ll_by_h: Dict[int, float] = {}

        if baseline_model:
            for h in horizons_seconds:
                h_instances = [inst for inst in instances if inst.horizon_seconds == h]
                if not h_instances:
                    continue
                y_true = [inst.target_matches_reality for inst in h_instances]
                probs = [
                    baseline_model.predict_probability(
                        entity_key=inst.entity_key,
                        variable_key=inst.variable_key,
                        reported_value=inst.reported_value,
                        observation_time=inst.observation_time,
                        forecast_origin=inst.forecast_origin_at,
                        horizon_seconds=h,
                        source_type=inst.source_type,
                    )
                    for inst in h_instances
                ]
                m = evaluate_predictions(
                    y_true=y_true,
                    y_prob=probs,
                    model_family=baseline_model.model_family,
                    model_version=baseline_model.model_version,
                    horizon_seconds=h,
                    baseline_run_key=f"{self.experiment_key}_{persistence_baseline_key}_h{h}",
                )
                metrics_by_model[persistence_baseline_key][h] = m
                if m.brier_score is not None:
                    baseline_brier_by_h[h] = m.brier_score
                if m.log_loss is not None:
                    baseline_ll_by_h[h] = m.log_loss

        # Now evaluate all other candidate models
        for m_name, model in self.models.items():
            if m_name == persistence_baseline_key:
                continue
            for h in horizons_seconds:
                h_instances = [inst for inst in instances if inst.horizon_seconds == h]
                if not h_instances:
                    continue
                y_true = [inst.target_matches_reality for inst in h_instances]
                probs = [
                    model.predict_probability(
                        entity_key=inst.entity_key,
                        variable_key=inst.variable_key,
                        reported_value=inst.reported_value,
                        observation_time=inst.observation_time,
                        forecast_origin=inst.forecast_origin_at,
                        horizon_seconds=h,
                        source_type=inst.source_type,
                    )
                    for inst in h_instances
                ]
                base_brier = baseline_brier_by_h.get(h)
                base_ll = baseline_ll_by_h.get(h)
                m = evaluate_predictions(
                    y_true=y_true,
                    y_prob=probs,
                    model_family=model.model_family,
                    model_version=model.model_version,
                    horizon_seconds=h,
                    baseline_brier=base_brier,
                    baseline_log_loss=base_ll,
                    baseline_run_key=f"{self.experiment_key}_{persistence_baseline_key}_h{h}",
                )
                metrics_by_model[m_name][h] = m

        return ModelComparisonResult(
            experiment_key=self.experiment_key,
            run_mode=self.run_mode,
            knowledge_basis=self.knowledge_basis,
            evaluation_time=eval_time,
            horizons_seconds=horizons_seconds,
            models=list(self.models.keys()),
            metrics_by_model=metrics_by_model,
            predictions_count=len(instances) * len(self.models),
        )

    def export_db_records(
        self,
        comparison: ModelComparisonResult,
        instances: List[EvaluationInstance],
    ) -> Dict[str, List[Dict[str, Any]]]:
        """
        Formats predictions and metrics into dictionaries directly conforming to
        the ml.model_runs, ml.model_metrics, and ml.predictions schema contracts.
        """
        model_runs: List[Dict[str, Any]] = []
        model_metrics: List[Dict[str, Any]] = []
        predictions: List[Dict[str, Any]] = []

        now_str = datetime.now(timezone.utc).isoformat()

        # Generate model_runs rows
        for m_name, model in self.models.items():
            run_key = f"{self.experiment_key}_{m_name}"
            model_runs.append({
                "run_key": run_key,
                "model_family": model.model_family,
                "model_version": model.model_version,
                "run_mode": self.run_mode,
                "knowledge_basis": self.knowledge_basis,
                "status": "succeeded",
                "hyperparameters": model.hyperparameters,
                "max_target_horizon_seconds": max(comparison.horizons_seconds),
                "started_at": now_str,
                "finished_at": now_str,
                "code_version": "engine.reliability_models_v1",
            })

            # Generate model_metrics rows
            h_map = comparison.metrics_by_model.get(m_name, {})
            for h, metric in h_map.items():
                if metric.brier_score is not None:
                    model_metrics.append({
                        "run_key": run_key,
                        "metric_key": "brier",
                        "horizon_seconds": h,
                        "split": metric.split,
                        "regime": metric.regime,
                        "value": metric.brier_score,
                        "n": metric.sample_count_labeled,
                        "note": metric.note or "Synthetic evaluation",
                    })
                if metric.log_loss is not None:
                    model_metrics.append({
                        "run_key": run_key,
                        "metric_key": "log_loss",
                        "horizon_seconds": h,
                        "split": metric.split,
                        "regime": metric.regime,
                        "value": metric.log_loss,
                        "n": metric.sample_count_labeled,
                        "note": metric.note or "Synthetic evaluation",
                    })
                if metric.brier_skill_vs_persistence is not None:
                    model_metrics.append({
                        "run_key": run_key,
                        "metric_key": "skill_vs_persistence",
                        "horizon_seconds": h,
                        "split": metric.split,
                        "regime": metric.regime,
                        "value": metric.brier_skill_vs_persistence,
                        "n": metric.sample_count_labeled,
                        "note": "Brier skill vs persistence baseline",
                    })

        # Generate predictions rows
        for inst in instances:
            for m_name, model in self.models.items():
                run_key = f"{self.experiment_key}_{m_name}"
                p = model.predict(
                    entity_key=inst.entity_key,
                    variable_key=inst.variable_key,
                    reported_value=inst.reported_value,
                    observation_time=inst.observation_time,
                    forecast_origin=inst.forecast_origin_at,
                    horizon_seconds=inst.horizon_seconds,
                    source_type=inst.source_type,
                )
                predictions.append({
                    "run_key": run_key,
                    "entity_key": inst.entity_key,
                    "variable_key": inst.variable_key,
                    "run_mode": self.run_mode,
                    "knowledge_basis": self.knowledge_basis,
                    "forecast_origin_at": inst.forecast_origin_at.isoformat(),
                    "input_cutoff": inst.forecast_origin_at.isoformat(),
                    "target_at": inst.target_at.isoformat(),
                    "horizon_seconds": inst.horizon_seconds,
                    "model_status": "succeeded",
                    "point_prediction": p.probability_matches_reality,
                    "calibration_status": "uncalibrated",
                    "value_origin": "model_prediction",
                })

        return {
            "model_runs": model_runs,
            "model_metrics": model_metrics,
            "predictions": predictions,
        }


# -----------------------------------------------------------------------------
# Synthetic Evaluation Dataset Generator
# -----------------------------------------------------------------------------

def generate_synthetic_evaluation_dataset(
    n_entities: int = 10,
    seed: int = 42,
    horizons_seconds: Optional[List[int]] = None,
    unlabeled_rate: float = 0.08,
) -> List[EvaluationInstance]:
    """
    Generates a deterministic synthetic evaluation set mirroring the MHash simulator dynamics
    (road accessibility and shelter operations in a rising river scenario).

    Treats a realistic fraction of outcomes as missing/unknown labels to test
    missingness handling in evaluation pipelines.
    """
    if horizons_seconds is None:
        horizons_seconds = [900, 1800, 3600]

    rng = random.Random(seed)
    instances: List[EvaluationInstance] = []

    base_time = datetime(2026, 10, 14, 10, 0, 0, tzinfo=timezone.utc)
    source_types = ["official", "facility", "sitrep_fields", "citizen", "news"]

    entities = [f"road-r{i:02d}" for i in range(1, n_entities + 1)]
    variables = ["accessibility"]

    # Assign synthetic ground-truth transition regimes to each road
    # e.g. some roads remain open, some flood at specific times, some flood and reopen
    for ent_idx, entity in enumerate(entities):
        # Closure onset between 15m and 120m
        close_onset_sec = 900.0 + (ent_idx % 4) * 1800.0
        # Reopening between 45m and 180m after closure (for reversible roads)
        reopen_onset_sec = close_onset_sec + 3600.0

        for report_idx in range(4):
            # Report observed between t0 and t0 + 2h
            obs_offset_sec = report_idx * 1800.0 + rng.uniform(0.0, 300.0)
            obs_time = base_time + timedelta(seconds=obs_offset_sec)

            # True state at observation time
            is_open_at_obs = not (close_onset_sec <= obs_offset_sec < reopen_onset_sec)
            reported_condition = "open" if is_open_at_obs else "blocked"

            # Occasionally citizen/news report an erroneous value at obs time
            src = rng.choice(source_types)
            if src in ("citizen", "news") and rng.random() < 0.20:
                reported_condition = "blocked" if reported_condition == "open" else "open"

            # Delivery delay (5 to 15 min)
            deliv_delay_sec = rng.uniform(300.0, 900.0)
            forecast_origin = obs_time + timedelta(seconds=deliv_delay_sec)

            for h in horizons_seconds:
                target_offset_sec = (forecast_origin - base_time).total_seconds() + h

                # Determine physical truth at target time
                # Injected unknown/unmonitored outcome (missing label)
                if rng.random() < unlabeled_rate:
                    truth_val = None
                else:
                    true_open = not (close_onset_sec <= target_offset_sec < reopen_onset_sec)
                    truth_val = "open" if true_open else "blocked"

                inst_id = f"eval-{entity}-rep{report_idx}-h{h}"
                inst = EvaluationInstance(
                    instance_id=inst_id,
                    entity_key=entity,
                    variable_key="accessibility",
                    reported_value=reported_condition,
                    source_type=src,
                    observation_time=obs_time,
                    forecast_origin_at=forecast_origin,
                    horizon_seconds=h,
                    ground_truth_value=truth_val,
                    is_synthetic=True,
                )
                instances.append(inst)

    return instances
