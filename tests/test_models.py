"""
Unit tests for engine/models.py value validation and data models.
"""

import unittest
from datetime import datetime, timezone
from engine.models import (
    Claim,
    Comparison,
    AssessmentVersion,
    VerificationTask,
    validate_value,
    ComparisonClassification,
    ReviewState,
)


class TestModels(unittest.TestCase):

    def test_valid_categorical_claim(self):
        c = Claim(
            entity_key="road-r12",
            variable_key="accessibility",
            value_text="open",
            scope_key="direction=eastbound",
            observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 34, tzinfo=timezone.utc),
        )
        self.assertEqual(c.value, "open")
        self.assertEqual(c.entity_key, "road-r12")

    def test_invalid_categorical_value_raises(self):
        with self.assertRaises(ValueError) as ctx:
            Claim(
                entity_key="road-r12",
                variable_key="accessibility",
                value_text="flooded",  # Not in ['open', 'restricted', 'blocked']
            )
        self.assertIn("not allowed", str(ctx.exception))

    def test_categorical_with_unit_raises(self):
        with self.assertRaises(ValueError) as ctx:
            Claim(
                entity_key="road-r12",
                variable_key="accessibility",
                value_text="open",
                unit_key="m",
            )
        self.assertIn("cannot have a unit", str(ctx.exception))

    def test_valid_continuous_claim(self):
        c = Claim(
            entity_key="river-gauge-1",
            variable_key="gauge_height",
            value_num=3.42,
            unit_key="m",
        )
        self.assertEqual(c.value, 3.42)

    def test_continuous_missing_unit_raises(self):
        with self.assertRaises(ValueError) as ctx:
            Claim(
                entity_key="river-gauge-1",
                variable_key="gauge_height",
                value_num=3.42,
            )
        self.assertIn("requires a unit", str(ctx.exception))

    def test_continuous_wrong_dimension_unit_raises(self):
        with self.assertRaises(ValueError) as ctx:
            Claim(
                entity_key="river-gauge-1",
                variable_key="gauge_height",
                value_num=3.42,
                unit_key="deg_c",  # Temperature instead of length
            )
        self.assertIn("does not match variable dimension", str(ctx.exception))

    def test_comparison_canonical_id_order(self):
        # Valid order: claim_a_id < claim_b_id
        comp = Comparison(
            claim_a_id=1,
            claim_b_id=2,
            classification=ComparisonClassification.DIRECT_CONTRADICTION.value,
            reason="Opposing states",
        )
        self.assertEqual(comp.claim_a_id, 1)

        # Invalid order: claim_a_id >= claim_b_id
        with self.assertRaises(ValueError) as ctx:
            Comparison(
                claim_a_id=2,
                claim_b_id=1,
                classification=ComparisonClassification.DIRECT_CONTRADICTION.value,
                reason="Opposing states",
            )
        self.assertIn("strictly less than", str(ctx.exception))

    def test_assessment_version_probability_guards(self):
        # Uncalibrated probability must raise
        with self.assertRaises(ValueError):
            AssessmentVersion(
                entity_key="road-r12",
                variable_key="accessibility",
                evaluated_at=datetime.now(timezone.utc),
                evidence_cutoff=datetime.now(timezone.utc),
                probability_current_state=0.85,
                calibration_status="uncalibrated",  # Invalid pairing
            )

        # Probability out of bounds must raise
        with self.assertRaises(ValueError):
            AssessmentVersion(
                entity_key="road-r12",
                variable_key="accessibility",
                evaluated_at=datetime.now(timezone.utc),
                evidence_cutoff=datetime.now(timezone.utc),
                probability_current_state=1.2,
                calibration_status="calibrated",
            )

    def test_verification_task_defaults(self):
        task = VerificationTask(
            task_key="verify-r12-001",
            dedupe_key="road-r12|accessibility|RELEVANT_CHANGE",
            entity_key="road-r12",
            variable_key="accessibility",
            required_observation="Inspect eastbound bridge approach",
            reason_codes=["RELEVANT_CHANGE_AFTER_OBSERVATION"],
        )
        self.assertEqual(task.status, "open")
        self.assertEqual(task.priority_rank, 1)


if __name__ == "__main__":
    unittest.main()
