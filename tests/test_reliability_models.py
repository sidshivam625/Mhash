"""
Unit tests for engine/reliability_models.py (Objective 5).
Verifies model predictions, monotonic aging, source reliability, Markov dynamics,
and prediction schema constraints.
"""

import math
import unittest
from datetime import datetime, timedelta, timezone

from engine.reliability_models import (
    BaseReliabilityModel,
    LastStatePersistenceModel,
    AgePersistenceModel,
    SourceAgeModel,
    TwoStateMarkovModel,
    ReliabilityPrediction,
)


class TestReliabilityModels(unittest.TestCase):

    def setUp(self):
        self.base_time = datetime(2026, 10, 14, 10, 0, 0, tzinfo=timezone.utc)
        self.obs_time = self.base_time
        self.origin_time = self.base_time + timedelta(minutes=5)  # 5 min delivery delay

    def test_last_state_persistence(self):
        model = LastStatePersistenceModel(clip_eps=1e-6)
        p = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
        )
        self.assertAlmostEqual(p, 1.0 - 1e-6, places=6)

        # Without clipping
        raw_model = LastStatePersistenceModel(clip_eps=None)
        p_raw = raw_model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=3600,
        )
        self.assertEqual(p_raw, 1.0)

    def test_age_persistence_monotonic_decay(self):
        model = AgePersistenceModel(default_half_life_seconds=1800.0)

        # Test at increasing horizons
        p_15m = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
        )
        p_30m = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=1800,
        )
        p_60m = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=3600,
        )

        # Monotonically decreasing
        self.assertGreater(p_15m, p_30m)
        self.assertGreater(p_30m, p_60m)
        self.assertGreater(p_60m, 0.0)

        # Exact half-life check: at tau = 1800s, p should be 0.50
        tau_1800_origin = self.obs_time  # 0 delivery delay
        p_half = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=tau_1800_origin,
            horizon_seconds=1800,
        )
        self.assertAlmostEqual(p_half, 0.50, places=4)

    def test_source_age_model_source_differentiation(self):
        model = SourceAgeModel(
            default_half_life_seconds=1800.0,
            asymptotic_floor=0.50,
        )

        # At the same horizon, official source should yield higher probability than citizen or news
        p_official = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
            source_type="official",
        )
        p_citizen = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
            source_type="citizen",
        )
        p_news = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
            source_type="news",
        )

        self.assertGreater(p_official, p_citizen)
        self.assertGreater(p_citizen, p_news)

        # Long-term asymptote should not fall below asymptotic_floor (0.50)
        p_far_future = model.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=100000,
            source_type="citizen",
        )
        self.assertAlmostEqual(p_far_future, 0.50, places=3)

    def test_two_state_markov_dynamics_and_stationary_limit(self):
        # a = 0.0003 (rate 0 -> 1), b = 0.0001 (rate 1 -> 0)
        # Stationary probability pi_0 = b / (a + b) = 0.0001 / 0.0004 = 0.25
        markov = TwoStateMarkovModel(
            rate_change=0.0003,
            rate_recovery=0.0001,
            use_source_accuracy=False,
        )
        self.assertAlmostEqual(markov.stationary_probability, 0.25, places=4)

        # At tau=0, P(0|0) should be 1.0
        p_zero = markov.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.obs_time,
            horizon_seconds=0,
        )
        self.assertAlmostEqual(p_zero, 1.0, places=4)

        # At very large tau, P(0|0) should converge to stationary limit pi_0 = 0.25
        p_inf = markov.predict_probability(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.obs_time,
            horizon_seconds=1000000,
        )
        self.assertAlmostEqual(p_inf, 0.25, places=3)

    def test_markov_model_invalid_rates(self):
        with self.assertRaises(ValueError):
            TwoStateMarkovModel(rate_change=-0.01, rate_recovery=0.01)
        with self.assertRaises(ValueError):
            TwoStateMarkovModel(rate_change=0.01, rate_recovery=0.0)

    def test_reliability_prediction_schema_constraints(self):
        model = AgePersistenceModel()
        pred = model.predict(
            entity_key="road-r12",
            variable_key="accessibility",
            reported_value="open",
            observation_time=self.obs_time,
            forecast_origin=self.origin_time,
            horizon_seconds=900,
        )
        self.assertIsInstance(pred, ReliabilityPrediction)
        self.assertEqual(pred.horizon_seconds, 900)
        self.assertEqual(pred.target_at, self.origin_time + timedelta(seconds=900))
        self.assertTrue(0.0 <= pred.probability_matches_reality <= 1.0)

        # Dictionary serialization
        d = pred.to_dict()
        self.assertEqual(d["entity_key"], "road-r12")
        self.assertEqual(d["model_status"], "succeeded")
        self.assertEqual(d["calibration_status"], "uncalibrated")

        # Invalid target_at vs horizon must raise
        with self.assertRaises(ValueError):
            ReliabilityPrediction(
                entity_key="road-r12",
                variable_key="accessibility",
                reported_value="open",
                forecast_origin_at=self.origin_time,
                target_at=self.origin_time + timedelta(seconds=1800),  # Mismatched
                horizon_seconds=900,
                probability_matches_reality=0.8,
                model_family="age_decay",
                model_version="v1.0",
            )


if __name__ == "__main__":
    unittest.main()
