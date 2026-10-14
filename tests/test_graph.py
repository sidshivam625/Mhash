"""
Unit tests for engine/graph.py.
Verifies bounded graph traversal and dependency tracing matching db/tests/30_graph_and_tasks.sql
(A05, A11).
"""

import unittest
from engine.graph import DependencyGraph, build_scenario_graph, MAX_GRAPH_DEPTH


class TestGraphEngine(unittest.TestCase):

    def test_scenario_relevant_change_path(self):
        """A05: access-shelter-a --DEPENDS_ON--> road-r12 <--MAY_AFFECT-- river-gauge-1."""
        g = build_scenario_graph()

        # Both directions: reaches access-shelter-a, road-r12, and river-gauge-1
        nbr_both = g.get_neighborhood("access-shelter-a", max_depth=3, direction="both")
        nodes_both = {r["node_id"] for r in nbr_both}
        self.assertEqual(len(nodes_both), 3)
        self.assertEqual(nodes_both, {"access-shelter-a", "road-r12", "river-gauge-1"})

        # Outgoing only: follows dependency chain (access-shelter-a -> road-r12)
        nbr_out = g.get_neighborhood("access-shelter-a", max_depth=3, direction="out")
        nodes_out = {r["node_id"] for r in nbr_out}
        self.assertEqual(len(nodes_out), 2)
        self.assertEqual(nodes_out, {"access-shelter-a", "road-r12"})

        # Relation-type filter: only DEPENDS_ON
        nbr_dep = g.get_neighborhood("access-shelter-a", max_depth=3, relation_types=["DEPENDS_ON"], direction="both")
        nodes_dep = {r["node_id"] for r in nbr_dep}
        self.assertEqual(len(nodes_dep), 2)
        self.assertEqual(nodes_dep, {"access-shelter-a", "road-r12"})

        # An unrelated entity (shelter-a) is NOT reached (no fabricated dependency)
        self.assertNotIn("shelter-a", nodes_both)

    def test_a11_cycle_avoidance(self):
        """A11: a 3-cycle yields exactly 3 nodes, each visited once."""
        g = DependencyGraph()
        g.add_edge("cyc-1", "cyc-2", "MAY_AFFECT")
        g.add_edge("cyc-2", "cyc-3", "MAY_AFFECT")
        g.add_edge("cyc-3", "cyc-1", "MAY_AFFECT")

        nbr = g.get_neighborhood("cyc-1", max_depth=6)
        nodes = [r["node_id"] for r in nbr]
        self.assertEqual(len(nodes), 3)
        self.assertEqual(set(nodes), {"cyc-1", "cyc-2", "cyc-3"})

    def test_a11_fan_out_cap(self):
        """A11: per-node fan-out cap is respected."""
        g = DependencyGraph()
        g.add_node("hub")
        for i in range(150):
            g.add_edge("hub", f"spoke-{i}", "MAY_AFFECT")

        # Request fan-out of 10
        nbr = g.get_neighborhood("hub", max_depth=3, max_fan_out=10)
        # Should have 1 start node + 10 spokes + 1 truncation sentinel
        self.assertLessEqual(len(nbr), 12)
        self.assertTrue(any(r.get("truncated") for r in nbr))


if __name__ == "__main__":
    unittest.main()
