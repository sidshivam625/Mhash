import { describe, expect, it } from 'vitest';
import type { Entity } from '@/api/types/workspace';
import { matchingEntities, reportableEntities, reportTypes, reportConditionLabel } from './reportChoices';

const entities: Entity[] = [
  { entity_key: 'bridge', name: 'Bridge Street', entity_type: 'road', geometry: null },
  { entity_key: 'fire', name: 'Cedar Ridge Fire', entity_type: 'hazard_event', geometry: null },
  { entity_key: 'center', name: 'Community center', entity_type: 'shelter', geometry: null },
  { entity_key: 'untracked', name: 'Unused Road', entity_type: 'road', geometry: null }
];

describe('guided report choices', () => {
  const eligible = reportableEntities({ entities, submission_fields: [
    { entity_key: 'bridge', variable_key: 'accessibility' },
    { entity_key: 'fire', variable_key: 'fire_area_acres' },
    { entity_key: 'center', variable_key: 'capacity_remaining' }
  ] });

  it('only presents entities configured for observations and names event types distinctly', () => {
    expect(eligible.map(entity => entity.entity_key)).toEqual(['bridge', 'fire', 'center']);
    expect(reportTypes(eligible, []).map(type => type.label)).toEqual(['Road or bridge', 'Shelter or support center', 'Disaster event']);
  });

  it('searches only within the selected type', () => {
    expect(matchingEntities(eligible, 'road', 'bridge').map(entity => entity.name)).toEqual(['Bridge Street']);
    expect(matchingEntities(eligible, 'road', 'fire')).toEqual([]);
    expect(matchingEntities(eligible, 'hazard_event', '').map(entity => entity.name)).toEqual(['Cedar Ridge Fire']);
  });

  it('uses plain report condition wording without changing stored variable keys', () => {
    expect(reportConditionLabel('accessibility', 'Accessibility (roads)')).toBe('Road access');
    expect(reportConditionLabel('surface_condition', 'Surface condition from registry')).toBe('Surface condition from registry');
  });
});
