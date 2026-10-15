import { describe, expect, it } from 'vitest';
import { geometryCentroid, hotspotsFromOverviews } from './explore';
import type { IncidentSummary, Overview } from '@/api/types/workspace';

describe('explore globe helpers', () => {
  it('computes a centroid across the antimeridian without jumping to Greenwich', () => {
    const center = geometryCentroid([{ type: 'MultiPoint', coordinates: [[179, 10], [-179, 10]] }]);
    expect(center?.lng).toBeCloseTo(180, 4);
    expect(center?.lat).toBeCloseTo(10, 2);
  });

  it('uses each incident overview geometry and newest observation time', () => {
    const incidents: IncidentSummary[] = [{
      incident_key: 'flood-a', name: 'Flood A', hazard_type: 'flood', data_mode: 'synthetic', description: null
    }];
    const overview = {
      entities: [{ geometry: { type: 'Point', coordinates: [77, 12] } }],
      evidence: [
        { observed_end: '2026-10-15T03:00:00Z', source: 'Older source', review_state: 'pending' },
        { observed_end: '2026-10-15T04:00:00Z', source: 'Latest source', review_state: 'accepted' }
      ],
      cards: [{ freshness: 'recent' }, { freshness: 'stale' }],
      time_zone: 'UTC'
    } as unknown as Overview;
    const result = hotspotsFromOverviews(incidents, new Map([['flood-a', overview]]));
    expect(result).toHaveLength(1);
    expect(result[0]?.lat).toBeCloseTo(12, 8);
    expect(result[0]?.lng).toBeCloseTo(77, 8);
    expect(result[0]?.timestamp).toBe('2026-10-15T04:00:00Z');
    expect(result[0]?.source).toBe('Latest source');
    expect(result[0]?.review_state).toBe('accepted');
    expect(result[0]?.freshness).toBe('1 recent · 1 stale');
  });

  it('skips incidents with no geocoded entities', () => {
    const incidents: IncidentSummary[] = [{
      incident_key: 'missing', name: 'No Geometry', hazard_type: 'flood', data_mode: 'live', description: null
    }];
    const overview = { entities: [{ geometry: null }], evidence: [] } as unknown as Overview;
    expect(hotspotsFromOverviews(incidents, new Map([['missing', overview]]))).toEqual([]);
  });
});
