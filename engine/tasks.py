"""
Verification task generator and deduplication manager.
Matches analysis.verification_tasks from 0008_trust_workflow.sql and db/tests/30_graph_and_tasks.sql.
"""

from __future__ import annotations
from datetime import datetime, timezone
from typing import List, Dict, Optional, Tuple

from engine.models import VerificationTask, TaskStatus, Claim, ReviewState


class TaskManager:
    """
    Manages the lifecycle of verification tasks:
    - Generates tasks triggered by relevant changes, conflicts, or stale evidence.
    - Strictly deduplicates tasks by dedupe_key (A03 / S18).
    - Automatically resolves tasks when qualifying accepted observations arrive.
    """

    def __init__(self):
        self.tasks_by_dedupe: Dict[str, VerificationTask] = {}
        self._next_id = 1

    def create_or_get_task(
        self,
        entity_key: str,
        variable_key: str,
        reason_code: str,
        trigger_id: str,
        required_observation: str,
        priority_rank: int = 1,
        desired_observation_after: Optional[datetime] = None,
        priority_policy: str = "decision_impact_v1",
        run_mode: str = "synthetic_scenario",
    ) -> Tuple[VerificationTask, bool]:
        """
        Idempotently creates a verification task.
        If an open task with the same dedupe_key exists, returns it with created=False.
        """
        dedupe_key = f"{entity_key}|{variable_key}|{reason_code}|{trigger_id}"

        existing = self.tasks_by_dedupe.get(dedupe_key)
        if existing is not None:
            return existing, False

        task_key = f"verify-{entity_key}-{self._next_id:03d}"
        task = VerificationTask(
            task_id=self._next_id,
            task_key=task_key,
            dedupe_key=dedupe_key,
            entity_key=entity_key,
            variable_key=variable_key,
            run_mode=run_mode,
            required_observation=required_observation,
            priority_policy=priority_policy,
            priority_rank=priority_rank,
            reason_codes=[reason_code],
            desired_observation_after=desired_observation_after,
            status=TaskStatus.OPEN.value,
        )
        self._next_id += 1
        self.tasks_by_dedupe[dedupe_key] = task
        return task, True

    def resolve_tasks_with_evidence(self, claim: Claim) -> List[VerificationTask]:
        """
        Resolves open verification tasks matching this entity and variable when
        new accepted evidence satisfies the desired observation time.
        """
        if claim.review_state not in (ReviewState.ACCEPTED.value, ReviewState.NOT_REQUIRED.value):
            return []

        resolved: List[VerificationTask] = []
        for task in self.tasks_by_dedupe.values():
            if task.status != TaskStatus.OPEN.value:
                continue
            if task.entity_key != claim.entity_key or task.variable_key != claim.variable_key:
                continue

            # Check if observation satisfies desired time
            if task.desired_observation_after is not None and claim.observed_end is not None:
                if claim.observed_end >= task.desired_observation_after:
                    task.status = TaskStatus.RESOLVED_BY_EVIDENCE.value
                    resolved.append(task)
            elif claim.observed_end is not None:
                task.status = TaskStatus.RESOLVED_BY_EVIDENCE.value
                resolved.append(task)

        return resolved

    def get_open_tasks(self) -> List[VerificationTask]:
        """Returns all currently open verification tasks sorted by priority."""
        return sorted(
            [t for t in self.tasks_by_dedupe.values() if t.status == TaskStatus.OPEN.value],
            key=lambda t: t.priority_rank,
        )
