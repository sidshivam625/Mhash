"""
Unit tests for engine/tasks.py.
Verifies verification task creation, deduplication (A03/S18), and evidence-based resolution (S17).
"""

import unittest
from datetime import datetime, timezone

from engine.models import Claim, ReviewState, TaskStatus
from engine.tasks import TaskManager


class TestTaskManager(unittest.TestCase):

    def setUp(self):
        self.mgr = TaskManager()
        self.t_rise = datetime(2026, 10, 14, 4, 48, tzinfo=timezone.utc)

    def test_task_creation_and_deduplication(self):
        """A03/S18: same need cannot create a duplicate task."""
        task1, created1 = self.mgr.create_or_get_task(
            entity_key="road-r12",
            variable_key="accessibility",
            reason_code="RELEVANT_CHANGE_AFTER_OBSERVATION",
            trigger_id="gauge-obs-001",
            required_observation="Inspect the eastbound bridge approach after the river rise",
            priority_rank=1,
            desired_observation_after=self.t_rise,
        )
        self.assertTrue(created1)
        self.assertEqual(task1.dedupe_key, "road-r12|accessibility|RELEVANT_CHANGE_AFTER_OBSERVATION|gauge-obs-001")
        self.assertEqual(task1.status, TaskStatus.OPEN.value)

        # Attempt to create the exact same task again
        task2, created2 = self.mgr.create_or_get_task(
            entity_key="road-r12",
            variable_key="accessibility",
            reason_code="RELEVANT_CHANGE_AFTER_OBSERVATION",
            trigger_id="gauge-obs-001",
            required_observation="Inspect the eastbound bridge approach after the river rise",
            priority_rank=1,
            desired_observation_after=self.t_rise,
        )
        self.assertFalse(created2)
        self.assertEqual(task1.task_id, task2.task_id)
        self.assertEqual(len(self.mgr.get_open_tasks()), 1)

    def test_task_resolution_by_qualifying_evidence(self):
        """S17: a qualifying accepted observation resolves the open task."""
        task, _ = self.mgr.create_or_get_task(
            entity_key="road-r12",
            variable_key="accessibility",
            reason_code="RELEVANT_CHANGE_AFTER_OBSERVATION",
            trigger_id="gauge-obs-001",
            required_observation="Inspect the eastbound bridge approach after the river rise",
            priority_rank=1,
            desired_observation_after=self.t_rise,
        )
        self.assertEqual(task.status, TaskStatus.OPEN.value)

        # Observation before the desired time does NOT resolve it
        early_claim = Claim(
            claim_id=1,
            entity_key="road-r12",
            variable_key="accessibility",
            value_text="open",
            observed_end=datetime(2026, 10, 14, 4, 30, tzinfo=timezone.utc),  # 10:00 (before rise at 10:18)
            review_state=ReviewState.ACCEPTED.value,
        )
        resolved = self.mgr.resolve_tasks_with_evidence(early_claim)
        self.assertEqual(len(resolved), 0)
        self.assertEqual(task.status, TaskStatus.OPEN.value)

        # Observation after the river rise (observed 10:25 = 04:55Z) resolves the task once accepted
        post_rise_claim = Claim(
            claim_id=5,
            entity_key="road-r12",
            variable_key="accessibility",
            value_text="blocked",
            observed_end=datetime(2026, 10, 14, 4, 55, tzinfo=timezone.utc),  # 10:25 (after rise)
            review_state=ReviewState.ACCEPTED.value,
        )
        resolved = self.mgr.resolve_tasks_with_evidence(post_rise_claim)
        self.assertEqual(len(resolved), 1)
        self.assertEqual(task.status, TaskStatus.RESOLVED_BY_EVIDENCE.value)
        self.assertEqual(len(self.mgr.get_open_tasks()), 0)


if __name__ == "__main__":
    unittest.main()
