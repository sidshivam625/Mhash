import type { EvidenceGraphEdge, EvidenceGraphNode } from '@/api/types/graph';

export type GraphPoint = { x: number; y: number };

// A bounded, deterministic layout so the same evidence graph does not jump on every render.
export function graphLayout(nodes: EvidenceGraphNode[], edges: EvidenceGraphEdge[], width = 920, height = 580): Map<string, GraphPoint> {
  const positions = new Map<string, GraphPoint>();
  const byKind = (kind: EvidenceGraphNode['kind']) => nodes.filter(node => node.kind === kind);
  const places = byKind('place'), reports = byKind('report'), sources = byKind('source');
  const polar = (index: number, total: number, radius: number, offset = 0): GraphPoint => {
    const angle = -Math.PI / 2 + offset + (2 * Math.PI * index) / Math.max(total, 1);
    return { x: width / 2 + Math.cos(angle) * radius, y: height / 2 + Math.sin(angle) * radius * .7 };
  };
  places.forEach((node, index) => positions.set(node.id, polar(index, places.length, places.length === 1 ? 0 : 150)));
  reports.forEach((node, index) => positions.set(node.id, polar(index, reports.length, 245, .15)));
  sources.forEach((node, index) => positions.set(node.id, polar(index, sources.length, 360, .45)));
  const links = edges.filter(edge => positions.has(edge.from) && positions.has(edge.to));
  // Short spring relaxation pulls reports toward their place and source while repulsion preserves legibility.
  for (let step = 0; step < 90; step++) {
    const forces = new Map(nodes.map(node => [node.id, { x: 0, y: 0 }]));
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = positions.get(nodes[i]!.id)!, b = positions.get(nodes[j]!.id)!;
      const dx = a.x - b.x, dy = a.y - b.y, d2 = Math.max(100, dx * dx + dy * dy);
      const strength = Math.min(3, 5000 / d2), length = Math.sqrt(d2);
      forces.get(nodes[i]!.id)!.x += dx / length * strength;
      forces.get(nodes[i]!.id)!.y += dy / length * strength;
      forces.get(nodes[j]!.id)!.x -= dx / length * strength;
      forces.get(nodes[j]!.id)!.y -= dy / length * strength;
    }
    for (const edge of links) {
      const a = positions.get(edge.from)!, b = positions.get(edge.to)!;
      const dx = b.x - a.x, dy = b.y - a.y, distance = Math.max(1, Math.hypot(dx, dy));
      const desired = edge.type === 'FROM' ? 125 : edge.type === 'ABOUT' ? 115 : 175;
      const pull = (distance - desired) * .008;
      forces.get(edge.from)!.x += dx / distance * pull; forces.get(edge.from)!.y += dy / distance * pull;
      forces.get(edge.to)!.x -= dx / distance * pull; forces.get(edge.to)!.y -= dy / distance * pull;
    }
    for (const node of nodes) {
      const point = positions.get(node.id)!, force = forces.get(node.id)!;
      point.x = Math.max(35, Math.min(width - 35, point.x + force.x));
      point.y = Math.max(35, Math.min(height - 35, point.y + force.y));
    }
  }
  return positions;
}
