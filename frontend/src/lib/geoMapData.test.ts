import { describe, expect, it } from 'vitest';
import type { Card, Entity } from '@/api/types/workspace';
import { acresToRadiusMeters, buildMapModel, circlePolygon, hazardColour, hazardLevel, EVIDENCE_COLOUR, HAZARD_NEUTRAL, NOT_TRACKED } from './geoMapData';
import { distanceMeters } from './geo';

const entity = (key: string, type: string, geometry: Entity['geometry']): Entity => ({ entity_key: key, name: key, entity_type: type, geometry });
const point = (x: number, y: number) => ({ type: 'Point', coordinates: [x, y] });
const report = (patch: object) => ({ claim_id: 1, value_text: null, value_num: null, unit_key: null, ...patch }) as never;
const card = (key: string, variable: string, patch: Partial<Card> = {}): Card => ({
  entity_key: key, name: key, entity_type: 'x', geometry: null, variable_key: variable, scope_key: '', current: null, latest_report: null, freshness: 'recent',
  comparison: null, age_seconds: 60, delay_seconds: 0, verified_origins: 1, rule: { max_age_seconds: 3600 } as never, evidence_count: 2, expired: false, ...patch
});

describe('circlePolygon', () => {
  it('draws a circle of the requested radius on the ground', () => {
    const centre: [number, number] = [-120.5, 38.5];
    const ring = circlePolygon(centre, 5000).coordinates[0] as [number, number][];
    for (const p of ring) expect(distanceMeters(centre, p)).toBeGreaterThan(4990);
    for (const p of ring) expect(distanceMeters(centre, p)).toBeLessThan(5010);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });
  it('turns acres into the radius of a circle of that area', () => {
    expect(acresToRadiusMeters(247.105)).toBeCloseTo(
      Math.sqrt((247.105 * 4046.8564224) / Math.PI), 6);
    expect(acresToRadiusMeters(0)).toBe(0);
    expect(acresToRadiusMeters(17900)).toBeGreaterThan(acresToRadiusMeters(280));
  });
});

describe('hazard levels', () => {
  it('ranks reported levels and shows an ended warning as neutral, not as a mild one', () => {
    const live = card('z', 'tsunami_warning_level', { current: report({ value_text: 'warning' }) });
    const ended = card('z', 'tsunami_warning_level', { current: report({ value_text: 'cancelled' }) });
    expect(hazardLevel([live])?.rank).toBe(2);
    expect(hazardLevel([ended])?.rank).toBeNull();
    expect(hazardColour(null)).toBe(HAZARD_NEUTRAL);
    expect(hazardColour(3)).not.toBe(hazardColour(1));
  });
  it('ignores a level that has only been reported, not accepted', () => {
    expect(hazardLevel([card('z', 'tsunami_warning_level', { latest_report: report({ value_text: 'major_warning' }) })])).toBeNull();
  });
  it('ignores variables that are not hazard levels', () => {
    expect(hazardLevel([card('z', 'accessibility', { current: report({ value_text: 'blocked' }) })])).toBeNull();
  });
});

describe('buildMapModel', () => {
  const entities = [
    entity('zone', 'evacuation_zone', { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] }),
    entity('road', 'road', { type: 'LineString', coordinates: [[0, 0], [1, 1]] }),
    entity('river', 'water_body', { type: 'LineString', coordinates: [[0, 1], [1, 0]] }),
    entity('gauge', 'station', point(0.5, 0.5)),
    entity('fire', 'hazard_event', point(0.2, 0.2)),
    entity('nowhere', 'shelter', null)
  ];

  it('sorts shapes into zones, roads, water and point markers, and skips places with no location', () => {
    const m = buildMapModel({ entities, cards: [], colourBy: 'evidence' });
    expect(m.zones.features).toHaveLength(1);
    expect(m.roads.features).toHaveLength(1);
    expect(m.water.features).toHaveLength(1);
    expect(m.points.map(p => p.entity_key).sort()).toEqual(['fire', 'gauge']);
    expect(m.types).not.toContain('shelter');
    expect(m.bounds).toEqual([0, 0, 1, 1]);
  });

  it('fits the view to the affected places, and offers a wider view when the hazard origin is far away', () => {
    const far = [...entities, entity('epicentre', 'hazard_event', point(40, 30))];
    const m = buildMapModel({ entities: far, cards: [], colourBy: 'evidence' });
    expect(m.bounds![2]).toBeLessThan(5);
    expect(m.widerBounds).toEqual([0, 0, 40, 30]);
    expect(buildMapModel({ entities, cards: [], colourBy: 'evidence' }).widerBounds).toBeNull();
  });

  it('colours by the worst evidence state, and untracked places neutrally', () => {
    const cards = [
      card('road', 'accessibility', { freshness: 'stale', age_seconds: 9000 }),
      card('road', 'surface', { freshness: 'recent', age_seconds: 10 })
    ];
    const m = buildMapModel({ entities, cards, colourBy: 'evidence' });
    expect(m.roads.features[0]!.properties!.colour).toBe(EVIDENCE_COLOUR.stale);
    expect(m.points.find(p => p.entity_key === 'gauge')!.colour).toBe(NOT_TRACKED);
  });

  it('never uses an evidence colour in hazard mode', () => {
    const cards = [card('zone', 'tsunami_warning_level', { current: report({ value_text: 'warning' }), freshness: 'stale', age_seconds: 99999 })];
    const hazard = buildMapModel({ entities, cards, colourBy: 'hazard' });
    const evidence = buildMapModel({ entities, cards, colourBy: 'evidence' });
    const used = hazard.zones.features[0]!.properties!.colour as string;
    expect(Object.values(EVIDENCE_COLOUR)).not.toContain(used);
    expect(evidence.zones.features[0]!.properties!.colour).not.toBe(used);
  });

  it('lets a caller override the evidence bucket (the zone view)', () => {
    const m = buildMapModel({ entities, cards: [], colourBy: 'evidence', bucketOverride: { zone: 'old' } });
    expect(m.zones.features[0]!.properties!.colour).toBe(EVIDENCE_COLOUR.old);
  });

  it('draws a reported fire area as a true-scale circle and marks unreviewed ones', () => {
    const accepted = card('fire', 'fire_area_acres', { current: report({ value_num: 1000 }) });
    const m = buildMapModel({ entities, cards: [accepted], colourBy: 'evidence' });
    expect(m.fireAreas).toHaveLength(1);
    expect(m.fireAreas[0]!.radiusMeters).toBeCloseTo(acresToRadiusMeters(1000), 6);
    expect(m.fireAreas[0]!.unreviewed).toBe(false);
    const pending = buildMapModel({ entities, cards: [card('fire', 'fire_area_acres', { latest_report: report({ value_num: 1000 }) })], colourBy: 'evidence' });
    expect(pending.fireAreas[0]!.unreviewed).toBe(true);
    expect(m.fires.features).toHaveLength(1);
  });

  it('sizes gauge and wave readings by value, with a cap', () => {
    const small = buildMapModel({ entities, cards: [card('gauge', 'gauge_height', { current: report({ value_num: 2 }) })], colourBy: 'evidence' });
    const big = buildMapModel({ entities, cards: [card('gauge', 'gauge_height', { current: report({ value_num: 9 }) })], colourBy: 'evidence' });
    const huge = buildMapModel({ entities, cards: [card('gauge', 'gauge_height', { current: report({ value_num: 5000 }) })], colourBy: 'evidence' });
    expect(big.readings[0]!.radiusPx).toBeGreaterThan(small.readings[0]!.radiusPx);
    expect(huge.readings[0]!.radiusPx).toBe(46);
  });

  it('flags places whose reports disagree, and weights report density by evidence count', () => {
    const cards = [card('gauge', 'river_trend', { comparison: { kind: 'disagreement', pending: false, claim_ids: [1, 2] }, evidence_count: 7 })];
    const m = buildMapModel({ entities, cards, colourBy: 'evidence' });
    expect(m.points.find(p => p.entity_key === 'gauge')!.disputed).toBe(true);
    expect(m.heat.features).toHaveLength(1);
    expect(m.heat.features[0]!.properties!.weight).toBe(7);
    expect(m.pulses.features).toHaveLength(1);
  });
});
