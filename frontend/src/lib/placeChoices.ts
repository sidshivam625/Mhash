import type { Entity } from '@/api/types/workspace';

const GROUPS = [
  { type: 'evacuation_zone', label: 'Zones' },
  { type: 'shelter', label: 'Shelters' },
  { type: 'road', label: 'Roads' }
] as const;

/** The incident itself and its hazard point are not places someone can follow. */
export function followablePlaces(places: Entity[]): Entity[] {
  return places.filter(place => place.entity_type !== 'hazard_event');
}

export function groupedFollowablePlaces(places: Entity[], pinned: string[]) {
  const remaining = followablePlaces(places).filter(place => !pinned.includes(place.entity_key));
  const named = GROUPS.map(group => ({ label: group.label, places: remaining.filter(place => place.entity_type === group.type) }));
  const other = remaining.filter(place => !GROUPS.some(group => group.type === place.entity_type));
  return [...named, { label: 'Other places', places: other }].filter(group => group.places.length > 0);
}
