"""
Typed graph and dependency traversal engine.
Implements bounded traversal matching analysis.neighborhood() and relation guards
from 0006_trust_graph.sql and db/tests/30_graph_and_tasks.sql.
"""

from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime
from typing import List, Dict, Set, Optional, Tuple, Any
from collections import deque


# Hard safety ceilings from 0006_trust_graph.sql
MAX_GRAPH_DEPTH = 6
MAX_GRAPH_FAN_OUT = 100
MAX_GRAPH_NODES = 1000

# Canonical relation types from ref.relation_types
ALLOWED_RELATION_TYPES = {
    "DEPENDS_ON",
    "MAY_AFFECT",
    "DERIVED_FROM",
    "SUPERSEDES",
    "SUPPORTS",
    "CONTRADICTS",
    "VERIFIES",
}


@dataclass
class Edge:
    from_node: str
    to_node: str
    relation_type: str
    method: str = "reviewed"
    rule_version: str = "dependencies-v1"
    quality_status: str = "reviewed"
    known_at: Optional[datetime] = None
    known_to: Optional[datetime] = None  # Retraction cutoff

    def __post_init__(self):
        if self.relation_type not in ALLOWED_RELATION_TYPES:
            raise ValueError(
                f"Unknown relation_type '{self.relation_type}'. Allowed: {ALLOWED_RELATION_TYPES}"
            )
        if self.from_node == self.to_node:
            raise ValueError("Self-relations are forbidden")


class DependencyGraph:
    """
    In-memory graph with bounded BFS traversal and replay-safe cutoff filtering.
    """

    def __init__(self):
        self.nodes: Dict[str, Dict[str, Any]] = {}
        # Adjacency: node -> list of outgoing Edges
        self.outgoing: Dict[str, List[Edge]] = {}
        # Adjacency: node -> list of incoming Edges
        self.incoming: Dict[str, List[Edge]] = {}

    def add_node(self, node_id: str, kind: str = "entity", metadata: Optional[Dict[str, Any]] = None):
        self.nodes[node_id] = {
            "node_id": node_id,
            "kind": kind,
            **(metadata or {}),
        }
        if node_id not in self.outgoing:
            self.outgoing[node_id] = []
        if node_id not in self.incoming:
            self.incoming[node_id] = []

    def add_edge(
        self,
        from_node: str,
        to_node: str,
        relation_type: str,
        method: str = "reviewed",
        rule_version: str = "dependencies-v1",
        known_at: Optional[datetime] = None,
        known_to: Optional[datetime] = None,
    ):
        if from_node not in self.nodes:
            self.add_node(from_node)
        if to_node not in self.nodes:
            self.add_node(to_node)

        edge = Edge(
            from_node=from_node,
            to_node=to_node,
            relation_type=relation_type,
            method=method,
            rule_version=rule_version,
            known_at=known_at,
            known_to=known_to,
        )
        self.outgoing[from_node].append(edge)
        self.incoming[to_node].append(edge)

    def is_edge_active_at(self, edge: Edge, cutoff: Optional[datetime]) -> bool:
        if cutoff is None:
            return edge.known_to is None
        if edge.known_at is not None and edge.known_at > cutoff:
            return False
        if edge.known_to is not None and edge.known_to <= cutoff:
            return False
        return True

    def get_neighborhood(
        self,
        start_node: str,
        max_depth: int = 3,
        max_nodes: int = 200,
        max_fan_out: int = 25,
        cutoff: Optional[datetime] = None,
        relation_types: Optional[List[str]] = None,
        direction: str = "both",
    ) -> List[Dict[str, Any]]:
        """
        Bounded breadth-first search matching SQL analysis.neighborhood().
        Enforces depth <= 6, fan-out <= 100, nodes <= 1000, and cycle avoidance.
        """
        # Clamp parameters to safety ceilings
        effective_depth = min(max_depth, MAX_GRAPH_DEPTH)
        effective_nodes = min(max_nodes, MAX_GRAPH_NODES)
        effective_fan_out = min(max_fan_out, MAX_GRAPH_FAN_OUT)

        if start_node not in self.nodes:
            return []

        visited: Set[str] = {start_node}
        results: List[Dict[str, Any]] = [
            {"node_id": start_node, "depth": 0, "path": [start_node], "truncated": False}
        ]

        queue: deque = deque([(start_node, 0, [start_node])])

        while queue and len(results) < effective_nodes:
            current_node, depth, path = queue.popleft()

            if depth >= effective_depth:
                continue

            # Gather candidate edges according to direction
            candidate_edges: List[Tuple[Edge, str]] = []
            if direction in ("out", "both"):
                for e in self.outgoing.get(current_node, []):
                    candidate_edges.append((e, e.to_node))
            if direction in ("in", "both"):
                for e in self.incoming.get(current_node, []):
                    candidate_edges.append((e, e.from_node))

            # Filter candidate edges by relation_types and active cutoff
            valid_candidates: List[Tuple[Edge, str]] = []
            for edge, neighbor in candidate_edges:
                if relation_types and edge.relation_type not in relation_types:
                    continue
                if not self.is_edge_active_at(edge, cutoff):
                    continue
                valid_candidates.append((edge, neighbor))

            # Apply fan-out limit
            fan_out_count = 0
            for edge, neighbor in valid_candidates:
                if neighbor in visited:
                    continue

                if fan_out_count >= effective_fan_out:
                    results.append({
                        "node_id": neighbor,
                        "depth": depth + 1,
                        "path": path + [neighbor],
                        "truncated": True,
                    })
                    break

                if len(results) >= effective_nodes:
                    results.append({
                        "node_id": neighbor,
                        "depth": depth + 1,
                        "path": path + [neighbor],
                        "truncated": True,
                    })
                    break

                visited.add(neighbor)
                fan_out_count += 1
                new_path = path + [neighbor]
                results.append({
                    "node_id": neighbor,
                    "depth": depth + 1,
                    "path": new_path,
                    "relation_type": edge.relation_type,
                    "truncated": False,
                })
                queue.append((neighbor, depth + 1, new_path))

        return results


def build_scenario_graph() -> DependencyGraph:
    """
    Builds the domain dependency graph from 10_road_shelter_synthetic.sql:
    - access-shelter-a --DEPENDS_ON--> road-r12
    - river-gauge-1    --MAY_AFFECT--> road-r12
    """
    g = DependencyGraph()
    g.add_node("access-shelter-a", kind="decision_requirement", metadata={"name": "Access to Shelter A"})
    g.add_node("road-r12", kind="road", metadata={"name": "Road R12 (fictional)"})
    g.add_node("shelter-a", kind="shelter", metadata={"name": "Shelter A (fictional)"})
    g.add_node("river-gauge-1", kind="station", metadata={"name": "River gauge 1 (fictional)"})

    # Domain dependencies
    g.add_edge(
        from_node="access-shelter-a",
        to_node="road-r12",
        relation_type="DEPENDS_ON",
        method="prepared_demo_access_requirement",
    )
    g.add_edge(
        from_node="river-gauge-1",
        to_node="road-r12",
        relation_type="MAY_AFFECT",
        method="prepared_demo_hydrology",
    )
    return g
