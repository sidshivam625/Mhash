import { describe, expect, it } from 'vitest';
import { graphLayout } from './graphLayout';

describe('graphLayout', () => {
  it('is stable and bounds places, reports and sources', () => {
    const nodes = [
      { id: 'place:p', kind: 'place' as const, label: 'Bridge' },
      { id: 'claim:1', kind: 'report' as const, label: 'closed' },
      { id: 'source:s', kind: 'source' as const, label: 'Bulletin' }
    ];
    const edges = [{ from: 'claim:1', to: 'place:p', type: 'ABOUT' }, { from: 'claim:1', to: 'source:s', type: 'FROM' }];
    const first = graphLayout(nodes, edges), second = graphLayout(nodes, edges);
    expect([...first]).toEqual([...second]);
    expect(new Set([...first.values()].map(point => `${point.x}:${point.y}`)).size).toBe(3);
    for (const point of first.values()) { expect(point.x).toBeGreaterThanOrEqual(35); expect(point.y).toBeLessThanOrEqual(545); }
  });
});
