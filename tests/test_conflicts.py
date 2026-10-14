"""
Unit tests for engine/conflicts.py.
Verifies conflict classification matching analysis.comparisons from 0005_trust_evidence.sql
and acceptance case A06.
"""

import unittest
from datetime import datetime, timezone

from engine.models import Claim, ComparisonClassification, ReviewState
from engine.conflicts import classify_comparison, compare_all_claims


class TestConflictEngine(unittest.TestCase):

    def setUp(self):
        self.scope_east = "direction=eastbound;section=bridge approach"
        self.scope_west = "direction=westbound;section=bridge approach"

        self.t_1000 = datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc)
        self.t_1025 = datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc)

        # Claim 1: Road R12 Eastbound is open at 10:00
        self.road_open = Claim(
            claim_id=1,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope_east,
            value_text="open",
            observed_start=self.t_1000,
            observed_end=self.t_1000,
        )

        # Claim 2: Road R12 Eastbound is blocked at 10:00 (exact same time)
        self.road_blocked_same_time = Claim(
            claim_id=2,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope_east,
            value_text="blocked",
            observed_start=self.t_1000,
            observed_end=self.t_1000,
        )

        # Claim 3: Road R12 Eastbound is blocked at 10:25 (25 min later)
        self.road_blocked_later = Claim(
            claim_id=3,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope_east,
            value_text="blocked",
            observed_start=self.t_1025,
            observed_end=self.t_1025,
        )

        # Claim 4: Road R12 Westbound is blocked at 10:00 (different scope)
        self.road_west_blocked = Claim(
            claim_id=4,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope_west,
            value_text="blocked",
            observed_start=self.t_1000,
            observed_end=self.t_1000,
        )

        # Claim 5: Shelter A is open (operational status)
        self.shelter_open = Claim(
            claim_id=5,
            entity_key="shelter-a",
            variable_key="operational_status",
            value_text="open",
            observed_start=self.t_1000,
            observed_end=self.t_1000,
        )

        # Claim 6: Shelter A has capacity remaining = 0
        self.shelter_full = Claim(
            claim_id=6,
            entity_key="shelter-a",
            variable_key="capacity_remaining",
            value_num=0.0,
            unit_key="count",
            observed_start=self.t_1000,
            observed_end=self.t_1000,
        )

    def test_direct_contradiction_same_time_same_scope(self):
        """A06: road open vs road blocked at concurrent time is a direct contradiction."""
        comp = classify_comparison(self.road_open, self.road_blocked_same_time)
        self.assertEqual(comp.classification, ComparisonClassification.DIRECT_CONTRADICTION.value)
        self.assertIn("Direct contradiction", comp.reason)
        self.assertEqual(comp.claim_a_id, 1)
        self.assertEqual(comp.claim_b_id, 2)

    def test_possible_state_change_different_times(self):
        """A06: road open at 10:00 vs road blocked at 10:25 reflects possible state change over time."""
        comp = classify_comparison(self.road_open, self.road_blocked_later)
        self.assertEqual(comp.classification, ComparisonClassification.POSSIBLE_STATE_CHANGE.value)
        self.assertIn("Possible state change", comp.reason)
        self.assertIn("25.0 min later", comp.reason)

    def test_compatible_different_properties_on_same_entity(self):
        """A06: 'Open and full' are compatible (shelter open vs capacity = 0)."""
        comp = classify_comparison(self.shelter_open, self.shelter_full)
        self.assertEqual(comp.classification, ComparisonClassification.COMPATIBLE.value)
        self.assertIn("Different properties", comp.reason)

    def test_spatial_mismatch_different_scopes(self):
        """Different travel directions (eastbound vs westbound) are a spatial mismatch, not a conflict."""
        comp = classify_comparison(self.road_open, self.road_west_blocked)
        self.assertEqual(comp.classification, ComparisonClassification.SPATIAL_MISMATCH.value)
        self.assertIn("Different scopes", comp.reason)

    def test_numerical_discrepancy(self):
        """Count or numeric values disagreeing on same entity/scope are classified as numerical discrepancy."""
        c1 = Claim(
            claim_id=10,
            entity_key="shelter-a",
            variable_key="capacity_remaining",
            value_num=82.0,
            unit_key="count",
        )
        c2 = Claim(
            claim_id=11,
            entity_key="shelter-a",
            variable_key="capacity_remaining",
            value_num=50.0,
            unit_key="count",
        )
        comp = classify_comparison(c1, c2)
        self.assertEqual(comp.classification, ComparisonClassification.NUMERICAL_DISCREPANCY.value)
        self.assertIn("delta: 32.00", comp.reason)


if __name__ == "__main__":
    unittest.main()
