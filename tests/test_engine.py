"""
End-to-end integration test for the MHash engine.
Exercises the complete 10:00-10:35 flood scenario (10_road_shelter_synthetic.sql).
"""

import unittest
from datetime import datetime, timezone, timedelta

from engine.models import Claim, ReviewState, ComparisonClassification, TaskStatus
from engine.freshness import compute_freshness
from engine.conflicts import classify_comparison
from engine.graph import build_scenario_graph
from engine.tasks import TaskManager


class TestEngineEndToEnd(unittest.TestCase):

    def test_complete_synthetic_flood_scenario(self):
        scope = "direction=eastbound;section=bridge approach"
        graph = build_scenario_graph()
        task_mgr = TaskManager()

        # ---------------------------------------------------------------------
        # Event 1 (10:00 observed, 10:04 received): Road R12 open
        # ---------------------------------------------------------------------
        claim_e1 = Claim(
            claim_id=1,
            record_id=1,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=scope,
            value_text="open",
            observed_start=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 34, tzinfo=timezone.utc),
            declared_origin_key="inspection-001",
            verified_origin_id=101,
            review_state=ReviewState.NOT_REQUIRED.value,
        )
        claims = [claim_e1]

        t_1004 = datetime(2026, 10, 14, 4, 34, tzinfo=timezone.utc)
        fresh_1004 = compute_freshness(claims, "road-r12", "accessibility", t_1004, scope_key=scope)
        self.assertEqual(fresh_1004.accepted_value_text, "open")
        self.assertEqual(fresh_1004.observation_age, timedelta(minutes=4))
        self.assertEqual(fresh_1004.delivery_delay, timedelta(minutes=4))
        self.assertEqual(fresh_1004.verified_origin_count, 1)

        # ---------------------------------------------------------------------
        # Event 2 (10:05 observed, 10:06 received): Shelter A capacity = 82
        # ---------------------------------------------------------------------
        claim_e2 = Claim(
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
        claims.append(claim_e2)

        # ---------------------------------------------------------------------
        # Event 3 (10:18 observed, 10:20 received): River gauge rises
        # ---------------------------------------------------------------------
        claim_e3 = Claim(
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
        claims.append(claim_e3)

        # Re-evaluate Road R12 at 10:20:
        # River rise occurred at 10:18, which is AFTER Road R12's last observation (10:00).
        # Tracing the graph: river-gauge-1 MAY_AFFECT road-r12
        t_1020 = datetime(2026, 10, 14, 4, 50, tzinfo=timezone.utc)
        nbr = graph.get_neighborhood("road-r12", max_depth=2, direction="in")
        affecting_entities = {n["node_id"] for n in nbr if n["node_id"] != "road-r12"}
        self.assertIn("river-gauge-1", affecting_entities)

        # River rise triggers a verification task for Road R12
        task, created = task_mgr.create_or_get_task(
            entity_key="road-r12",
            variable_key="accessibility",
            reason_code="RELEVANT_CHANGE_AFTER_OBSERVATION",
            trigger_id="gauge-obs-001",
            required_observation="Inspect eastbound bridge approach after river rise",
            priority_rank=1,
            desired_observation_after=claim_e3.observed_end,
        )
        self.assertTrue(created)
        self.assertEqual(len(task_mgr.get_open_tasks()), 1)

        # ---------------------------------------------------------------------
        # Event 4 (10:22 received): 3 news copies repeat E1
        # ---------------------------------------------------------------------
        copies = [
            Claim(
                claim_id=10 + i,
                record_id=10 + i,
                entity_key="road-r12",
                variable_key="accessibility",
                scope_key=scope,
                value_text="open",
                observed_start=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
                observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),
                scenario_received_at=datetime(2026, 10, 14, 4, 52, tzinfo=timezone.utc),
                declared_origin_key="inspection-001",
                verified_origin_id=None,
                review_state=ReviewState.NOT_REQUIRED.value,
            )
            for i in range(1, 4)
        ]
        claims.extend(copies)

        t_1023 = datetime(2026, 10, 14, 4, 53, tzinfo=timezone.utc)
        fresh_1023 = compute_freshness(claims, "road-r12", "accessibility", t_1023, scope_key=scope)
        # Provenance invariant: 1 verified origin, 3 unverified copies
        self.assertEqual(fresh_1023.verified_origin_count, 1)
        self.assertEqual(fresh_1023.unverified_claim_count, 3)
        self.assertEqual(fresh_1023.observation_age, timedelta(minutes=23))

        # ---------------------------------------------------------------------
        # Event 5 (10:25 observed, 10:27 received): Field report says blocked (Pending Review)
        # ---------------------------------------------------------------------
        claim_e5 = Claim(
            claim_id=5,
            record_id=5,
            entity_key="road-r12",
            variable_key="accessibility",
            scope_key=scope,
            value_text="blocked",
            observed_start=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            observed_end=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),
            scenario_received_at=datetime(2026, 10, 14, 4, 57, tzinfo=timezone.utc),
            review_state=ReviewState.PENDING.value,
        )
        claims.append(claim_e5)

        t_1028 = datetime(2026, 10, 14, 4, 58, tzinfo=timezone.utc)
        fresh_1028 = compute_freshness(claims, "road-r12", "accessibility", t_1028, scope_key=scope)
        # Field report is latest received, but accepted remains 'open' until approved
        self.assertEqual(fresh_1028.latest_received_claim_id, 5)
        self.assertEqual(fresh_1028.accepted_value_text, "open")
        self.assertIn("has_unreviewed_report", fresh_1028.flags)

        # Conflict classification between official 10:00 report and 10:25 field report
        comp = classify_comparison(claim_e1, claim_e5)
        self.assertEqual(comp.classification, ComparisonClassification.POSSIBLE_STATE_CHANGE.value)

        # ---------------------------------------------------------------------
        # Reviewer Action (10:30): Reviewer accepts the field report
        # ---------------------------------------------------------------------
        claim_e5.review_state = ReviewState.ACCEPTED.value

        t_1030 = datetime(2026, 10, 14, 5, 0, tzinfo=timezone.utc)
        fresh_1030 = compute_freshness(claims, "road-r12", "accessibility", t_1030, scope_key=scope)
        self.assertEqual(fresh_1030.accepted_value_text, "blocked")

        # The accepted field report automatically resolves the verification task!
        resolved = task_mgr.resolve_tasks_with_evidence(claim_e5)
        self.assertEqual(len(resolved), 1)
        self.assertEqual(task.status, TaskStatus.RESOLVED_BY_EVIDENCE.value)
        self.assertEqual(len(task_mgr.get_open_tasks()), 0)

        # ---------------------------------------------------------------------
        # Event 8 (10:34 observed, 10:35 received): Shelter capacity drops to 18
        # ---------------------------------------------------------------------
        claim_e8 = Claim(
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
        claims.append(claim_e8)

        t_1036 = datetime(2026, 10, 14, 5, 6, tzinfo=timezone.utc)
        fresh_shelter = compute_freshness(claims, "shelter-a", "capacity_remaining", t_1036)
        fresh_road = compute_freshness(claims, "road-r12", "accessibility", t_1036, scope_key=scope)

        # Capacity age refreshed to 2 minutes
        self.assertEqual(fresh_shelter.accepted_value_num, 18.0)
        self.assertEqual(fresh_shelter.observation_age, timedelta(minutes=2))

        # Road access retains its own observation age (10:36 - 10:25 = 11 minutes)
        self.assertEqual(fresh_road.accepted_value_text, "blocked")
        self.assertEqual(fresh_road.observation_age, timedelta(minutes=11))


if __name__ == "__main__":
    unittest.main()
