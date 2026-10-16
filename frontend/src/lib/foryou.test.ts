import { describe, expect, it } from 'vitest';
import type { ChangeEntry } from '@/api/types/public';
import type { Entity } from '@/api/types/workspace';
import { comparisonStatus } from './changeComparison';
import { groupedFollowablePlaces } from './placeChoices';

const change: ChangeEntry = {
  kind: 'went_stale', id: 'road|accessibility|', entity_key: 'road', name: 'Bridge Road',
  variable_key: 'accessibility', variable_name: 'Accessibility', was: 'open', now: 'open',
  was_state: 'fresh', state: 'stale', was_observed_end: '2026-10-14T08:00:00Z',
  observed_end: '2026-10-14T08:00:00Z', was_expired: false, expired: false,
  was_disputed: false, disputed: false, text: ''
};

describe('For You comparison', () => {
  it('shows a freshness crossing even when the reported value is identical', () => {
    expect(comparisonStatus(change, 'before')).toBe('Within freshness limit');
    expect(comparisonStatus(change, 'now')).toBe('Past freshness limit');
  });
  it('shows dispute and expiry independently of freshness', () => {
    expect(comparisonStatus({ ...change, disputed: true }, 'now')).toBe('Sources disputed · Past freshness limit');
    expect(comparisonStatus({ ...change, expired: true }, 'now')).toBe('Report expired · Past freshness limit');
  });
});

describe('followable places', () => {
  const entity = (entity_key: string, entity_type: string): Entity => ({ entity_key, entity_type, name: entity_key, geometry: null });
  it('groups all followable places, including places with no report, and excludes the hazard event', () => {
    const groups = groupedFollowablePlaces([
      entity('fire', 'hazard_event'), entity('zone', 'evacuation_zone'), entity('shelter', 'shelter'), entity('road', 'road')
    ], ['road']);
    expect(groups.map(group => [group.label, group.places.map(place => place.entity_key)])).toEqual([
      ['Zones', ['zone']], ['Shelters', ['shelter']]
    ]);
  });
});
