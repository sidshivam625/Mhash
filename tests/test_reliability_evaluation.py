"""
Unit and integration tests for metrics and evaluation pipeline (Objective 5).
Verifies:
- Brier score, log loss, calibration (ECE), and skill score correctness.
- Missing labels: unknown outcomes are treated as missing labels, NEVER as false.
- Negative skill is preserved and recorded honestly.
- Conformity with ml.model_runs, ml.model_metrics, ml.predictions schema.
- Synthetic labeling and reproducibility.
"""

import math
import unittest
from datetime import datetime, timedelta, timezone

from engine.metrics import (
    calculate_brier_score,
    calculate_log_loss,
    calculate_calibration,
    calculate_skill_score,
    evaluate_predictions,
)
from engine.evaluation import (
    EvaluationInstance,
    ReliabilityEvaluationPipeline,
    generate_synthetic_evaluation_dataset,
)


class TestReliabilityEvaluation(unittest.TestCase):

    def test_brier_score_known_values(self):
        # Perfect predictions
        self.assertAlmostEqual(calculate_brier_score([1, 0, 1], [1.0, 0.0, 1.0]), 0.0)
        # Worst predictions
        self.assertAlmostEqual(calculate_brier_score([1, 0], [0.0, 1.0]), 1.0)
        # Uniform 0.5 predictions
        self.assertAlmostEqual(calculate_brier_score([1, 0], [0.5, 0.5]), 0.25)

    def test_log_loss_known_values(self):
        # Perfect predictions (with eps clipping)
        ll_perfect = calculate_log_loss([1, 0], [1.0, 0.0])
        self.assertLess(ll_perfect, 1e-10)

        # 50/50 predictions
        ll_half = calculate_log_loss([1, 0], [0.5, 0.5])
        self.assertAlmostEqual(ll_half, math.log(2.0), places=5)

    def test_calibration_ece_and_bins(self):
        # Perfectly calibrated: y in {0, 1}, prob in {0.2, 0.8}
        # In bin [0.2, 0.4), p=0.2, 1 positive out of 5 -> acc=0.2 -> gap=0
        y_true = [0, 0, 0, 0, 1, 1, 1, 1, 1, 0]
        y_prob = [0.2, 0.2, 0.2, 0.2, 0.2, 0.8, 0.8, 0.8, 0.8, 0.8]
        ece, mce, bins = calculate_calibration(y_true, y_prob, n_bins=5)
        self.assertAlmostEqual(ece, 0.0, places=5)
        self.assertAlmostEqual(mce, 0.0, places=5)
        self.assertEqual(len(bins), 5)

    def test_skill_score_preserves_negative_skill(self):
        # Baseline = 0.25, candidate = 0.20 -> Skill = 1 - 0.20/0.25 = +0.20
        self.assertAlmostEqual(calculate_skill_score(0.20, 0.25), 0.20)

        # Baseline = 0.25, candidate = 0.35 -> Skill = 1 - 0.35/0.25 = -0.40
        neg_skill = calculate_skill_score(0.35, 0.25)
        self.assertAlmostEqual(neg_skill, -0.40)
        # Ensure negative skill is preserved honestly, not clipped to 0
        self.assertLess(neg_skill, 0.0)

    def test_unknown_outcomes_treated_as_missing_labels_never_as_false(self):
        """
        Critical requirement: Treat unknown outcomes as missing labels, never as false.
        If unknown outcomes were treated as 0 (false), a true condition that was unobserved
        would incorrectly penalize the model.
        """
        # 4 instances: two 1s, one 0, and one unknown (None)
        y_true_with_missing = [1, 1, 0, None]
        # Predict 1.0 for all
        probs = [1.0, 1.0, 1.0, 1.0]

        metrics = evaluate_predictions(
            y_true=y_true_with_missing,
            y_prob=probs,
            model_family="persistence",
            model_version="v1.0",
            horizon_seconds=900,
        )

        self.assertEqual(metrics.sample_count_total, 4)
        self.assertEqual(metrics.sample_count_labeled, 3)
        self.assertEqual(metrics.sample_count_missing, 1)

        # Brier score should be evaluated ONLY on the 3 labeled items:
        # y = [1, 1, 0], p = [1.0, 1.0, 1.0]
        # errors: (1-1)^2 + (1-1)^2 + (1-0)^2 = 1.0 / 3 = 0.333333
        # IF missing was treated as false: errors would be (1-0)^2 + (1-0)^2 = 2.0 / 4 = 0.50
        self.assertAlmostEqual(metrics.brier_score, 1.0 / 3.0, places=5)
        self.assertNotEqual(metrics.brier_score, 0.50)

    def test_pipeline_export_db_records_schema_conformity(self):
        """
        Verifies that exported records conform to ml.model_runs, ml.model_metrics,
        and ml.predictions schemas from 0009_ml.sql.
        """
        pipeline = ReliabilityEvaluationPipeline(
            experiment_key="test_schema_experiment",
            run_mode="synthetic_scenario",
            knowledge_basis="observation_time",
        )
        instances = generate_synthetic_evaluation_dataset(
            n_entities=3,
            seed=101,
            horizons_seconds=[900, 1800],
            unlabeled_rate=0.10,
        )
        comparison = pipeline.run_evaluation(instances, horizons_seconds=[900, 1800])
        db_records = pipeline.export_db_records(comparison, instances)

        # 1. Check model_runs
        self.assertIn("model_runs", db_records)
        runs = db_records["model_runs"]
        self.assertEqual(len(runs), len(pipeline.models))
        for r in runs:
            self.assertIn("run_key", r)
            self.assertIn("model_family", r)
            self.assertEqual(r["status"], "succeeded")
            self.assertEqual(r["run_mode"], "synthetic_scenario")
            self.assertEqual(r["knowledge_basis"], "observation_time")
            self.assertIsInstance(r["hyperparameters"], dict)

        # 2. Check model_metrics
        self.assertIn("model_metrics", db_records)
        metrics = db_records["model_metrics"]
        self.assertGreater(len(metrics), 0)
        for m in metrics:
            self.assertIn(m["metric_key"], ("brier", "log_loss", "skill_vs_persistence"))
            self.assertIn(m["horizon_seconds"], (900, 1800))
            self.assertIsInstance(m["value"], float)
            self.assertGreaterEqual(m["n"], 0)

        # 3. Check predictions
        self.assertIn("predictions", db_records)
        preds = db_records["predictions"]
        self.assertEqual(len(preds), len(instances) * len(pipeline.models))
        for p in preds:
            self.assertEqual(p["model_status"], "succeeded")
            self.assertIn("point_prediction", p)
            self.assertTrue(0.0 <= p["point_prediction"] <= 1.0)
            self.assertEqual(p["calibration_status"], "uncalibrated")
            self.assertEqual(p["value_origin"], "model_prediction")
            self.assertIn(p["horizon_seconds"], (900, 1800))

    def test_reproducibility(self):
        """
        Verifies that running with identical seed produces identical datasets and metrics.
        """
        inst1 = generate_synthetic_evaluation_dataset(n_entities=5, seed=777)
        inst2 = generate_synthetic_evaluation_dataset(n_entities=5, seed=777)

        self.assertEqual(len(inst1), len(inst2))
        for i1, i2 in zip(inst1, inst2):
            self.assertEqual(i1.reported_value, i2.reported_value)
            self.assertEqual(i1.ground_truth_value, i2.ground_truth_value)
            self.assertEqual(i1.target_matches_reality, i2.target_matches_reality)

        pipeline = ReliabilityEvaluationPipeline(experiment_key="repro_test")
        res1 = pipeline.run_evaluation(inst1)
        res2 = pipeline.run_evaluation(inst2)

        for m_name in res1.models:
            for h in res1.horizons_seconds:
                m1 = res1.metrics_by_model[m_name][h]
                m2 = res2.metrics_by_model[m_name][h]
                self.assertEqual(m1.brier_score, m2.brier_score)
                self.assertEqual(m1.log_loss, m2.log_loss)
                self.assertEqual(m1.expected_calibration_error, m2.expected_calibration_error)


if __name__ == "__main__":
    unittest.main()
