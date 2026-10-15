import type { Entity, Overview } from '@/api/types/workspace';

const TYPE_LABELS: Record<string, string> = {
  road: 'Road or bridge',
  shelter: 'Shelter or support center',
  evacuation_zone: 'Evacuation zone',
  station: 'Gauge or sensor',
  water_body: 'River or coast',
  hazard_event: 'Disaster event',
  region: 'Area',
  building: 'Building',
  condition_event: 'Condition change',
  decision_requirement: 'Decision',
  person_group: 'Group of people',
  other: 'Other'
};

const TYPE_ORDER = ['road', 'shelter', 'evacuation_zone', 'station', 'water_body', 'region', 'hazard_event'];

const TYPE_EXPLANATIONS: Record<string, string> = {
  road: 'Access or condition on a named road',
  shelter: 'Whether a center is open or has space',
  evacuation_zone: 'A warning for a named zone',
  station: 'A reading from a named gauge',
  water_body: 'A condition along a river or coast',
  region: 'A condition for a named area',
  hazard_event: 'A measurement about the event itself'
};

const CONDITION_LABELS: Record<string, string> = {
  accessibility: 'Road access',
  operational_status: 'Whether the shelter is operating',
  capacity_remaining: 'Spaces remaining',
  evacuation_status: 'Evacuation notice status',
  gauge_height: 'Gauge water level',
  river_trend: 'Whether the river is rising or falling',
  fire_area_acres: 'Reported fire size',
  containment_percent: 'Reported fire containment'
};

export function reportConditionLabel(key: string, fallback: string): string {
  return CONDITION_LABELS[key] ?? fallback;
}

export function reportableEntities(overview: Pick<Overview, 'entities' | 'submission_fields'>): Entity[] {
  const allowed = new Set(overview.submission_fields.map(field => field.entity_key));
  return overview.entities.filter(entity => allowed.has(entity.entity_key));
}

export function reportTypes(entities: Entity[], descriptions: { entity_type: string; description: string }[]) {
  const counts = new Map<string, number>();
  for (const entity of entities) counts.set(entity.entity_type, (counts.get(entity.entity_type) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({
    key,
    count,
    label: TYPE_LABELS[key] ?? descriptions.find(type => type.entity_type === key)?.description ?? key.replaceAll('_', ' '),
    explanation: TYPE_EXPLANATIONS[key] ?? 'A tracked item in this incident'
  })).sort((a, b) => {
    const ai = TYPE_ORDER.indexOf(a.key), bi = TYPE_ORDER.indexOf(b.key);
    return (ai < 0 ? TYPE_ORDER.length : ai) - (bi < 0 ? TYPE_ORDER.length : bi) || a.label.localeCompare(b.label);
  });
}

export function matchingEntities(entities: Entity[], type: string, query: string): Entity[] {
  const needle = query.trim().toLocaleLowerCase();
  return entities.filter(entity => entity.entity_type === type && (!needle || entity.name.toLocaleLowerCase().includes(needle)));
}
