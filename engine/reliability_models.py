"""
Baseline Reliability Assessment Models for MHash (Objective 5).
Estimates the probability that a reported disaster condition (e.g. road open,
shelter operational) still matches physical reality after a specified horizon
(e.g., 15, 30, 60 minutes).

Four baseline models:
1. Last-state persistence: Assumes the reported condition remains unchanged.
2. Age-based persistence: Probability decreases with total report age.
3. Source + age model: Combines source reliability prior and age-based decay.
4. Two-state Markov model: Models transitions between states (e.g. open/closed),
   including reversals, converging to ergodic stationary probability.

All models produce outputs conforming to the ml.predictions / ml.model_runs schema contracts.
"""

from __future__ import annotations
import math
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Union


# Default source reliability priors (competence / accuracy of source types)
DEFAULT_SOURCE_RELIABILITIES: Dict[str, float] = {
    "official": 0.96,
    "facility": 0.92,
    "sitrep_fields": 0.88,
    "field_observer": 0.85,
    "citizen": 0.65,
    "news": 0.60,
    "social": 0.55,
    "default": 0.75,
}

# Default property half-lives (seconds) for age decay
DEFAULT_PROPERTY_HALF_LIVES: Dict[str, float] = {
    "accessibility": 1800.0,       # 30 min half-life for road accessibility
    "operational_status": 3600.0,   # 60 min half-life for shelter operational status
    "capacity_remaining": 900.0,    # 15 min half-life for shelter capacity
    "evacuation_status": 1800.0,    # 30 min half-life for evacuation status
    "default": 1800.0,
}


@dataclass
class ReliabilityPrediction:
    """
    Prediction result conforming to the ml.predictions contract (0009_ml.sql).
    """
    entity_key: str
    variable_key: str
    reported_value: Any
    forecast_origin_at: datetime
    target_at: datetime
    horizon_seconds: int
    probability_matches_reality: float
    model_family: str
    model_version: str
    calibration_status: str = "uncalibrated"
    metadata: Dict[str, Any] = field(default_factory=dict)

    def __post_init__(self):
        if not (0.0 <= self.probability_matches_reality <= 1.0):
            raise ValueError(
                f"Probability must be in [0, 1], got {self.probability_matches_reality}"
            )
        expected_target = self.forecast_origin_at.timestamp() + self.horizon_seconds
        actual_target = self.target_at.timestamp()
        if abs(expected_target - actual_target) > 1.0:
            raise ValueError(
                f"target_at ({self.target_at}) must equal forecast_origin_at + horizon_seconds ({self.horizon_seconds}s)"
            )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "entity_key": self.entity_key,
            "variable_key": self.variable_key,
            "reported_value": self.reported_value,
            "forecast_origin_at": self.forecast_origin_at.isoformat(),
            "target_at": self.target_at.isoformat(),
            "horizon_seconds": self.horizon_seconds,
            "point_prediction": self.probability_matches_reality,
            "model_family": self.model_family,
            "model_version": self.model_version,
            "calibration_status": self.calibration_status,
            "model_status": "succeeded",
            "metadata": self.metadata,
        }


class BaseReliabilityModel(ABC):
    """
    Abstract base class for baseline reliability assessment models.
    """

    def __init__(
        self,
        model_family: str,
        model_version: str = "v1.0",
        hyperparameters: Optional[Dict[str, Any]] = None,
    ):
        self.model_family = model_family
        self.model_version = model_version
        self.hyperparameters = hyperparameters or {}

    @abstractmethod
    def predict_probability(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> float:
        """
        Estimate P(reality at forecast_origin + horizon matches reported_value).
        """
        pass

    def predict(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> ReliabilityPrediction:
        """
        Generates a typed ReliabilityPrediction instance.
        """
        prob = self.predict_probability(
            entity_key=entity_key,
            variable_key=variable_key,
            reported_value=reported_value,
            observation_time=observation_time,
            forecast_origin=forecast_origin,
            horizon_seconds=horizon_seconds,
            source_type=source_type,
            metadata=metadata,
        )
        target_at = datetime.fromtimestamp(
            forecast_origin.timestamp() + horizon_seconds, tz=timezone.utc
        )
        return ReliabilityPrediction(
            entity_key=entity_key,
            variable_key=variable_key,
            reported_value=reported_value,
            forecast_origin_at=forecast_origin,
            target_at=target_at,
            horizon_seconds=horizon_seconds,
            probability_matches_reality=prob,
            model_family=self.model_family,
            model_version=self.model_version,
            metadata=metadata or {},
        )

    def compute_total_age(
        self, observation_time: datetime, forecast_origin: datetime, horizon_seconds: int
    ) -> float:
        """
        Computes total elapsed age tau = (forecast_origin - observation_time) + horizon.
        """
        obs_age = max(0.0, (forecast_origin - observation_time).total_seconds())
        return obs_age + max(0.0, float(horizon_seconds))


class LastStatePersistenceModel(BaseReliabilityModel):
    """
    Model 1: Last-State Persistence Baseline.
    Assumes that the reported condition remains true indefinitely.

    Formula:
        P(matches reality) = 1.0 (optionally clipped by clip_eps for log-loss stability)

    Assumptions:
        - The world is static.
        - Once a road is reported open, it remains open.
    Limitations:
        - Catastrophic log-loss penalty when changes occur.
        - Provides no discrimination across time horizons or report age.
    """

    def __init__(
        self,
        clip_eps: Optional[float] = None,
        model_version: str = "v1.0",
    ):
        super().__init__(
            model_family="persistence",
            model_version=model_version,
            hyperparameters={"clip_eps": clip_eps},
        )
        self.clip_eps = clip_eps

    def predict_probability(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> float:
        if self.clip_eps is not None and self.clip_eps > 0.0:
            return 1.0 - self.clip_eps
        return 1.0


class AgePersistenceModel(BaseReliabilityModel):
    """
    Model 2: Age-Based Persistence Baseline.
    Survival / decay model where the probability of condition holding decreases
    with the total elapsed age tau = observation_age + horizon_seconds.

    Formula:
        tau = (forecast_origin - observation_time) + horizon_seconds
        P(matches reality) = exp(-lambda * tau) = 2^(-tau / t_half)

    Assumptions:
        - Information reliability decays continuously as time passes.
        - Change is treated as an absorbing or non-reversing event.
    Limitations:
        - Decays toward 0 even if the true environmental base rate is > 0.
        - Cannot model state reversals (e.g., road reopening).
        - Treats all sources equally regardless of authority or method.
    """

    def __init__(
        self,
        default_half_life_seconds: float = 1800.0,
        property_half_lives: Optional[Dict[str, float]] = None,
        min_probability: float = 0.0,
        model_version: str = "v1.0",
    ):
        params = {
            "default_half_life_seconds": default_half_life_seconds,
            "property_half_lives": property_half_lives or DEFAULT_PROPERTY_HALF_LIVES,
            "min_probability": min_probability,
        }
        super().__init__(
            model_family="age_decay",
            model_version=model_version,
            hyperparameters=params,
        )
        self.default_half_life = default_half_life_seconds
        self.property_half_lives = property_half_lives or DEFAULT_PROPERTY_HALF_LIVES
        self.min_probability = min_probability

    def get_half_life(self, variable_key: str) -> float:
        return self.property_half_lives.get(variable_key, self.default_half_life)

    def predict_probability(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> float:
        tau = self.compute_total_age(observation_time, forecast_origin, horizon_seconds)
        t_half = self.get_half_life(variable_key)
        if t_half <= 0.0:
            return self.min_probability
        # lambda = ln(2) / t_half
        decay_rate = math.log(2.0) / t_half
        prob = math.exp(-decay_rate * tau)
        prob = max(self.min_probability, min(1.0, prob))
        return prob


class SourceAgeModel(BaseReliabilityModel):
    """
    Model 3: Source + Age Reliability Model.
    Combines initial source reliability with age-based exponential decay toward
    an asymptotic environmental base rate.

    Formula:
        tau = (forecast_origin - observation_time) + horizon_seconds
        S = source_reliabilities.get(source_type, default)
        P(matches reality) = p_floor + (S - p_floor) * exp(-lambda * tau)

    Assumptions:
        - High-credibility sources start with higher probability at tau=0.
        - As time passes without reconfirmation, confidence decays toward
          an uninformative baseline floor (e.g. 0.50).
    Limitations:
        - Source reliability parameters are heuristic priors until sufficient
          adjudicated labels exist.
        - Does not explicitly model hazard transition rates or state reversals.
    """

    def __init__(
        self,
        source_reliabilities: Optional[Dict[str, float]] = None,
        default_half_life_seconds: float = 1800.0,
        property_half_lives: Optional[Dict[str, float]] = None,
        asymptotic_floor: float = 0.50,
        model_version: str = "v1.0",
    ):
        params = {
            "source_reliabilities": source_reliabilities or DEFAULT_SOURCE_RELIABILITIES,
            "default_half_life_seconds": default_half_life_seconds,
            "property_half_lives": property_half_lives or DEFAULT_PROPERTY_HALF_LIVES,
            "asymptotic_floor": asymptotic_floor,
        }
        super().__init__(
            model_family="source_age",
            model_version=model_version,
            hyperparameters=params,
        )
        self.source_reliabilities = source_reliabilities or DEFAULT_SOURCE_RELIABILITIES
        self.default_half_life = default_half_life_seconds
        self.property_half_lives = property_half_lives or DEFAULT_PROPERTY_HALF_LIVES
        self.asymptotic_floor = max(0.0, min(1.0, asymptotic_floor))

    def get_source_reliability(self, source_type: Optional[str]) -> float:
        if source_type is None:
            return self.source_reliabilities.get("default", 0.75)
        return self.source_reliabilities.get(source_type, self.source_reliabilities.get("default", 0.75))

    def get_half_life(self, variable_key: str) -> float:
        return self.property_half_lives.get(variable_key, self.default_half_life)

    def predict_probability(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> float:
        tau = self.compute_total_age(observation_time, forecast_origin, horizon_seconds)
        t_half = self.get_half_life(variable_key)
        s_prior = self.get_source_reliability(source_type)
        decay_rate = math.log(2.0) / t_half if t_half > 0 else 0.0

        p_floor = self.asymptotic_floor
        # S_effective = max(p_floor, s_prior)
        prob = p_floor + (s_prior - p_floor) * math.exp(-decay_rate * tau)
        return max(0.0, min(1.0, prob))


class TwoStateMarkovModel(BaseReliabilityModel):
    """
    Model 4: Continuous-Time Two-State Markov Chain Baseline.
    Models transitions between two states (e.g., State 0 = condition holds;
    State 1 = condition changed/incompatible), explicitly allowing reversals
    (e.g. open -> closed -> open).

    Formula (Chapman-Kolmogorov forward equation solution):
        Rate matrix Q:
            [-a,  a]  (a = rate from matching to not-matching, e.g. open -> closed)
            [ b, -b]  (b = rate from not-matching to matching, e.g. closed -> open)

        P(X_tau = 0 | X_0 = 0) = b / (a + b) + (a / (a + b)) * exp(-(a + b) * tau)

    With source observation error alpha = P(observed=0 | X_0=0):
        P(X_tau = 0 | obs=0) = alpha * P_00(tau) + (1 - alpha) * P_10(tau)
        where P_10(tau) = b / (a + b) - (b / (a + b)) * exp(-(a + b) * tau)

    Long-run ergodic limit:
        lim_{tau -> inf} P = b / (a + b) = pi_0 (stationary distribution).

    Assumptions:
        - Markov property (future depends only on current state, memoryless).
        - Exponential sojourn times with constant transition rates.
    Limitations:
        - Real disaster dynamics have time-varying transition rates (e.g. river crest).
        - Homogeneous rates across road network without topology.
    """

    def __init__(
        self,
        rate_change: float = 0.0003,      # a: rate matching -> non-matching (e.g. 1 / 3333s ~ 1/hour)
        rate_recovery: float = 0.0001,    # b: rate non-matching -> matching (e.g. 1 / 10000s ~ 1/2.7hours)
        use_source_accuracy: bool = True,
        source_reliabilities: Optional[Dict[str, float]] = None,
        model_version: str = "v1.0",
    ):
        params = {
            "rate_change": rate_change,
            "rate_recovery": rate_recovery,
            "use_source_accuracy": use_source_accuracy,
            "source_reliabilities": source_reliabilities or DEFAULT_SOURCE_RELIABILITIES,
        }
        super().__init__(
            model_family="markov_two_state",
            model_version=model_version,
            hyperparameters=params,
        )
        if rate_change <= 0.0 or rate_recovery <= 0.0:
            raise ValueError("Transition rates rate_change and rate_recovery must be positive")
        self.rate_change = rate_change
        self.rate_recovery = rate_recovery
        self.use_source_accuracy = use_source_accuracy
        self.source_reliabilities = source_reliabilities or DEFAULT_SOURCE_RELIABILITIES

    @property
    def stationary_probability(self) -> float:
        """Stationary probability of state 0 (matching): pi_0 = b / (a + b)."""
        return self.rate_recovery / (self.rate_change + self.rate_recovery)

    def predict_probability(
        self,
        entity_key: str,
        variable_key: str,
        reported_value: Any,
        observation_time: datetime,
        forecast_origin: datetime,
        horizon_seconds: int,
        source_type: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> float:
        tau = self.compute_total_age(observation_time, forecast_origin, horizon_seconds)
        a = self.rate_change
        b = self.rate_recovery
        total_rate = a + b

        # P_00(tau) = P(X_tau = 0 | X_0 = 0)
        p_00 = (b / total_rate) + (a / total_rate) * math.exp(-total_rate * tau)

        if not self.use_source_accuracy:
            return max(0.0, min(1.0, p_00))

        # P_10(tau) = P(X_tau = 0 | X_0 = 1)
        p_10 = (b / total_rate) - (b / total_rate) * math.exp(-total_rate * tau)

        alpha = self.source_reliabilities.get(
            source_type or "", self.source_reliabilities.get("default", 0.75)
        )
        prob = alpha * p_00 + (1.0 - alpha) * p_10
        return max(0.0, min(1.0, prob))
