import { describe, expect, it } from 'vitest';
import type { Card, Entity, FreshnessRule } from '@/api/types/workspace';
import { bucketOf, buildZoneCoverage, representativePoint } from './spatial';

const rule = (max: number): FreshnessRule => ({ max_age_seconds: max } as FreshnessRule);
const square = (x: number, y: number, size = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]] });

const zone = (key: string, x: number, y: number): Entity => ({ entity_key: key, name: key, entity_type: 'evacuation_zone', geometry: square(x, y) });
const card = (key: string, at: [number, number], patch: Partial<Card> = {}): Card => ({
  entity_key: key, name: key, entity_type: 'road', geometry: { type: 'Point', coordinates: at }, variable_key: 'accessibility', scope_key: '',
  current: null, latest_report: null, freshness: 'recent', comparison: null, age_seconds: 600, delay_seconds: 0, verified_origins: 1,
  rule: rule(3600), evidence_count: 1, expired: false, ...patch
});

describe('bucketOf', () => {
  it('grades recent and stale properties against their own limit', () => {
    expect(bucketOf(card('a', [0, 0], { age_seconds: 600, rule: rule(3600) }))).toBe('fresh');
    expect(bucketOf(card('a', [0, 0], { age_seconds: 3000, rule: rule(3600) }))).toBe('aging');
    expect(bucketOf(card('a', [0, 0], { freshness: 'stale', age_seconds: 7200, rule: rule(3600) }))).toBe('stale');
    expect(bucketOf(card('a', [0, 0], { freshness: 'stale', age_seconds: 20000, rule: rule(3600) }))).toBe('old');
  });
  it('keeps unreviewed, untimed, unruled and missing apart, and never calls them fresh', () => {
    expect(bucketOf(card('a', [0, 0], { freshness: 'unconfirmed', age_seconds: null }))).toBe('unconfirmed');
    expect(bucketOf(card('a', [0, 0], { freshness: 'unknown_time', age_seconds: null }))).toBe('untimed');
    expect(bucketOf(card('a', [0, 0], { freshness: 'no_rule', age_seconds: 10, rule: null }))).toBe('unruled');
    expect(bucketOf(card('a', [0, 0], { freshness: 'missing', age_seconds: null }))).toBe('none');
  });
});

describe('representativePoint', () => {
  it('handles points, lines and polygons, and tolerates missing geometry', () => {
    expect(representativePoint({ type: 'Point', coordinates: [1, 2] })).toEqual([1, 2]);
    expect(representativePoint({ type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 2]] })).toEqual([1, 1]);
    expect(representativePoint(square(0, 0, 2))).toEqual([1, 1]);
    expect(representativePoint(null)).toBeNull();
  });
});

describe('buildZoneCoverage', () => {
  const zones = [zone('west', 0, 0), zone('east', 2, 0), zone('empty', 4, 0)];

  it('puts each property in the zone that contains it and reports the worst bucket', () => {
    const cards = [
      card('bridge', [0.5, 0.5], { freshness: 'stale', age_seconds: 8000, rule: rule(3600) }),
      card('shelter', [0.6, 0.4]),
      card('road', [2.5, 0.5])
    ];
    const { cells, outside } = buildZoneCoverage(cards, zones);
    const west = cells.find(c => c.zone.entity_key === 'west')!;
    const east = cells.find(c => c.zone.entity_key === 'east')!;
    expect(west.cards.map(c => c.entity_key)).toEqual(['bridge', 'shelter']);
    expect(west.worst).toBe('stale');
    expect(west.counts.fresh).toBe(1);
    expect(west.oldestAgeSeconds).toBe(8000);
    expect(west.newestAgeSeconds).toBe(600);
    expect(east.worst).toBe('fresh');
    expect(outside).toEqual([]);
  });

  it('says "no usable report" for a zone with nothing tracked, and never calls it fresh', () => {
    const { cells } = buildZoneCoverage([], zones);
    const empty = cells.find(c => c.zone.entity_key === 'empty')!;
    expect(empty.worst).toBe('none');
    expect(empty.cards).toHaveLength(0);
    expect(empty.newestAgeSeconds).toBeNull();
  });

  it('counts a missing report as the worst thing in a zone, and lists properties outside every zone', () => {
    const cards = [card('gauge', [0.5, 0.5], { freshness: 'missing', age_seconds: null }), card('far', [9, 9])];
    const { cells, outside } = buildZoneCoverage(cards, zones);
    expect(cells.find(c => c.zone.entity_key === 'west')!.worst).toBe('none');
    expect(outside.map(c => c.entity_key)).toEqual(['far']);
  });

  it('counts a zone\'s own property in that zone even when its centre is outside the polygon', () => {
    const own = card('west', [50, 50]);
    const { cells } = buildZoneCoverage([own], zones);
    expect(cells.find(c => c.zone.entity_key === 'west')!.cards).toEqual([own]);
  });

  it('ignores non-polygon entities of the zone type', () => {
    const bad: Entity = { entity_key: 'dot', name: 'dot', entity_type: 'evacuation_zone', geometry: { type: 'Point', coordinates: [0, 0] } };
    expect(buildZoneCoverage([], [bad]).cells).toEqual([]);
  });
});
