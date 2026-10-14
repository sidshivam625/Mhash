"""
Unit tests for engine/freshness.py.
Directly replicates the database acceptance tests from db/tests/20_freshness_and_replay.sql
(A01, A02, A03, A04, A10).
"""

import unittest
from datetime import datetime, timezone, timedelta

from engine.models import Claim, ReviewState
from engine.freshness import compute_freshness, FreshnessResult


class TestFreshnessEngine(unittest.TestCase):

    def setUp(self):
        # Scenario base time: 10:00 IST = 04:30 UTC
        self.scope = "direction=eastbound;section=bridge approach"

        # E1: Road R12 reports open. Observed 10:00 (04:30Z), Received 10:04 (04:34Z)
        self.claim_e1 = Claim(
            claim_id=1,
            record_id=1,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope,
            value_text="open",
            observed_start=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 34, tzinfo=timezone.utc),
            declared_origin_key="inspection-001",
            verified_origin_id=101,  # Verified origin
            review_state=ReviewState.NOT_REQUIRED.value,
        )

        # E2: Shelter A reports 82 spaces. Observed 10:05 (04:35Z), Received 10:06 (04:36Z)
        self.claim_e2 = Claim(
            claim_id=2,
            record_id=2,
            entity_key="shelter-a",
            variable_key="capacity_remaining",
            value_num=82.0,
            unit_key="count",
            observed_start=datetime(2026, 10, 14, 4, 35, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 35, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 36, tzinfo=timezone.utc),
            verified_origin_id=102,
            review_state=ReviewState.NOT_REQUIRED.value,
        )

        # E3: River gauge rise. Observed 10:18 (04:48Z), Received 10:20 (04:50Z)
        self.claim_e3 = Claim(
            claim_id=3,
            record_id=3,
            entity_key="river-gauge-1",
            variable_key="river_trend",
            value_text="rising",
            observed_start=datetime(2026, 10, 14, 4, 48, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 48, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 50, tzinfo=timezone.utc),
            verified_origin_id=103,
            review_state=ReviewState.NOT_REQUIRED.value,
        )

        # E4: 3 republications of E1 at 10:22 (04:52Z). Unverified copies.
        self.copies = [
            Claim(
                claim_id=10 + i,
                record_id=10 + i,
                entity_key="road-r12",
                variable_key="accessibility",
                scope_key=self.scope,
                value_text="open",
                observed_start=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
                observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
                scenario_received_at=datetime(2026, 10, 14, 4, 52, tzinfo=timezone.utc),
                declared_origin_key="inspection-001",
                verified_origin_id=None,  # Unverified declared origin only
                review_state=ReviewState.NOT_REQUIRED.value,
            )
            for i in range(1, 4)
        ]

        # E5: Field observer reports blocked. Observed 10:25 (04:55Z), Received 10:27 (04:57Z)
        self.claim_e5_pending = Claim(
            claim_id=5,
            record_id=5,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope,
            value_text="blocked",
            observed_start=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 57, tzinfo=timezone.utc),
            review_state=ReviewState.PENDING.value,  # Pending review!
        )

        # E8: Shelter A capacity drops to 18. Observed 10:34 (05:04Z), Received 10:35 (05:05Z)
        self.claim_e8 = Claim(
            claim_id=8,
            record_id=8,
            entity_key="shelter-a",
            variable_key="capacity_remaining",
            value_num=18.0,
            unit_key="count",
            observed_start=datetime(2026, 10, 14, 5, 4, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 5, 4, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 5, 5, tzinfo=timezone.utc),
            verified_origin_id=108,
            review_state=ReviewState.NOT_REQUIRED.value,
        )

    def test_a01_observation_age_on_receipt_is_not_zero(self):
        """A01: observed 10:00, received 10:04 => at receipt age is 4 minutes (not zero)."""
        cutoff = datetime(2026, 10, 14, 4, 34, tzinfo=timezone.utc)
        claims = [self.claim_e1]

        res = compute_freshness(claims, "road-r12", "accessibility", cutoff, scope_key=self.scope)

        self.assertEqual(res.observation_age, timedelta(minutes=4))
        self.assertEqual(res.delivery_delay, timedelta(minutes=4))
        self.assertEqual(res.time_since_receipt, timedelta(0))
        self.assertEqual(res.accepted_value_text, "open")

    def test_a01_age_advances_over_time_while_delay_stays_fixed(self):
        """Viewed later at 10:20 (04:50Z), age is 20 min, delivery delay unchanged = 4 min."""
        cutoff = datetime(2026, 10, 14, 4, 50, tzinfo=timezone.utc)
        claims = [self.claim_e1]

        res = compute_freshness(claims, "road-r12", "accessibility", cutoff, scope_key=self.scope)

        self.assertEqual(res.observation_age, timedelta(minutes=20))
        self.assertEqual(res.delivery_delay, timedelta(minutes=4))
        self.assertEqual(res.time_since_receipt, timedelta(minutes=16))

    def test_a03_republished_copies_do_not_refresh_age_or_add_independent_origins(self):
        """A03: 3 republications at 10:22 neither refresh age nor add independent origins."""
        cutoff = datetime(2026, 10, 14, 4, 53, tzinfo=timezone.utc)  # 10:23
        claims = [self.claim_e1] + self.copies

        res = compute_freshness(claims, "road-r12", "accessibility", cutoff, scope_key=self.scope)

        # Age is 23 minutes (10:23 - 10:00)
        self.assertEqual(res.observation_age, timedelta(minutes=23))
        # Exactly 1 verified origin
        self.assertEqual(res.verified_origin_count, 1)
        # 3 unverified copy claims
        self.assertEqual(res.unverified_claim_count, 3)
        self.assertIn("SINGLE_ORIGIN_ONLY", res.reason_codes)

    def test_a04_property_independence(self):
        """A04: 10:35 capacity update refreshes capacity only; road keeps its own age."""
        cutoff = datetime(2026, 10, 14, 5, 6, tzinfo=timezone.utc)  # 10:36
        claims = [self.claim_e1, self.claim_e2, self.claim_e8]

        # Shelter capacity
        res_shelter = compute_freshness(claims, "shelter-a", "capacity_remaining", cutoff)
        self.assertEqual(res_shelter.observation_age, timedelta(minutes=2))
        self.assertEqual(res_shelter.accepted_value_num, 18.0)

        # Road access keeps its own age (10:36 - 10:00 = 36 minutes)
        res_road = compute_freshness(claims, "road-r12", "accessibility", cutoff, scope_key=self.scope)
        self.assertEqual(res_road.observation_age, timedelta(minutes=36))

    def test_a10_knowledge_cutoff_isolation(self):
        """A10: river rise received 10:20 is unknown at 10:19, known at 10:20."""
        claims = [self.claim_e3]

        # Cutoff at 10:19 (04:49Z)
        res_before = compute_freshness(
            claims, "river-gauge-1", "river_trend", datetime(2026, 10, 14, 4, 49, tzinfo=timezone.utc)
        )
        self.assertIsNone(res_before.latest_accepted_claim_id)
        self.assertIsNone(res_before.latest_received_claim_id)

        # Cutoff at 10:20 (04:50Z)
        res_after = compute_freshness(
            claims, "river-gauge-1", "river_trend", datetime(2026, 10, 14, 4, 50, tzinfo=timezone.utc)
        )
        self.assertEqual(res_after.accepted_value_text, "rising")

    def test_pending_vs_accepted_review_states(self):
        """Unreviewed field report becomes latest_received but not latest_accepted until reviewed."""
        cutoff = datetime(2026, 10, 14, 4, 58, tzinfo=timezone.utc)  # 10:28
        claims = [self.claim_e1, self.claim_e5_pending]

        res = compute_freshness(claims, "road-r12", "accessibility", cutoff, scope_key=self.scope)

        # Latest received is the pending 10:25 field report
        self.assertEqual(res.latest_received_claim_id, 5)
        self.assertEqual(res.latest_received_observed_end, datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc))

        # Latest accepted remains the 10:00 official inspection
        self.assertEqual(res.latest_accepted_claim_id, 1)
        self.assertEqual(res.accepted_value_text, "open")
        self.assertIn("has_unreviewed_report", res.flags)
        self.assertIn("UNREVIEWED_REPORT_PRESENT", res.reason_codes)

        # Now simulate reviewer accepting the field report
        claim_e5_accepted = Claim(
            claim_id=5,
            record_id=5,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope,
            value_text="blocked",
            observed_start=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 57, tzinfo=timezone.utc),
            review_state=ReviewState.ACCEPTED.value,  # Accepted!
        )
        res_reviewed = compute_freshness(
            [self.claim_e1, claim_e5_accepted], "road-r12", "accessibility", cutoff, scope_key=self.scope
        )
        self.assertEqual(res_reviewed.latest_accepted_claim_id, 5)
        self.assertEqual(res_reviewed.accepted_value_text, "blocked")

    def test_a02_older_observation_delivered_later_does_not_become_current(self):
        """A02: an older observation delivered later stays in history and never displaces newer observation."""
        claims = [self.claim_e1]

        # An older observation (observed 04:10Z) delivered later (05:10Z)
        older_claim = Claim(
            claim_id=99,
            record_id=99,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=self.scope,
            value_text="blocked",
            observed_start=datetime(2026, 10, 14, 4, 10, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 10, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 5, 10, tzinfo=timezone.utc),
            review_state=ReviewState.ACCEPTED.value,
        )

        cutoff = datetime(2026, 10, 14, 5, 11, tzinfo=timezone.utc)
        res = compute_freshness([self.claim_e1, older_claim], "road-r12", "accessibility", cutoff, scope_key=self.scope)

        # The newer observation (observed 04:30) remains the accepted current one
        self.assertEqual(res.latest_accepted_claim_id, 1)
        self.assertEqual(res.accepted_value_text, "open")


if __name__ == "__main__":
    unittest.main()
