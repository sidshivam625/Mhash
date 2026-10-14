// On-device geometry. A person's position never leaves the phone: the server sends the places, and the phone works
// out which zone it is inside and which tracked places are nearest.
import type { Entity, GeoJsonGeometry } from '@/api/types/workspace';

export type LngLat = [number, number];
type Ring = LngLat[];

const EARTH_RADIUS_M = 6371008.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

export function distanceMeters(a: LngLat, b: LngLat): number {
  const dLat = toRadians(b[1] - a[1]), dLng = toRadians(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a[1])) * Math.cos(toRadians(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Flat local projection in metres around `origin`; accurate enough for distances within a district. */
const project = (p: LngLat, origin: LngLat): [number, number] =>
  [toRadians(p[0] - origin[0]) * EARTH_RADIUS_M * Math.cos(toRadians(origin[1])), toRadians(p[1] - origin[1]) * EARTH_RADIUS_M];

function distanceToSegment(p: LngLat, a: LngLat, b: LngLat): number {
  const [px, py] = project(p, p), [ax, ay] = project(a, p), [bx, by] = project(b, p);
  const dx = bx - ax, dy = by - ay, lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointInRing(p: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as LngLat, [xj, yj] = ring[j] as LngLat;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Polygons of a geometry, each as [outer ring, ...holes]. */
function polygonsOf(geometry: GeoJsonGeometry): Ring[][] {
  if (geometry.type === 'Polygon') return [geometry.coordinates as Ring[]];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Ring[][];
  return [];
}

export function pointInGeometry(p: LngLat, geometry: GeoJsonGeometry | null): boolean {
  if (!geometry) return false;
  return polygonsOf(geometry).some(([outer, ...holes]) => outer !== undefined && pointInRing(p, outer) && !holes.some(h => pointInRing(p, h)));
}

export function distanceToGeometry(p: LngLat, geometry: GeoJsonGeometry | null): number {
  if (!geometry) return Infinity;
  if (geometry.type === 'Point') return distanceMeters(p, geometry.coordinates as LngLat);
  if (pointInGeometry(p, geometry)) return 0;
  const lines: Ring[] = geometry.type === 'LineString' ? [geometry.coordinates as Ring]
    : geometry.type === 'MultiLineString' ? (geometry.coordinates as Ring[])
      : polygonsOf(geometry).flat();
  let best = Infinity;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, distanceToSegment(p, line[i] as LngLat, line[i + 1] as LngLat));
  }
  return best;
}

export const zonesContaining = (p: LngLat, places: Entity[]): Entity[] => places.filter(place => pointInGeometry(p, place.geometry));

export interface NearbyPlace {
  entity_key: string;
  name: string;
  entity_type: string;
  distance_m: number;
}

export function nearest(p: LngLat, places: Entity[], options: { max?: number; withinMeters?: number; types?: string[] } = {}): NearbyPlace[] {
  const { max = 5, withinMeters = Infinity, types } = options;
  return places
    .filter(place => place.geometry && (!types || types.includes(place.entity_type)))
    .map(place => ({ entity_key: place.entity_key, name: place.name, entity_type: place.entity_type, distance_m: Math.round(distanceToGeometry(p, place.geometry)) }))
    .filter(place => place.distance_m <= withinMeters)
    .sort((a, b) => a.distance_m - b.distance_m)
    .slice(0, max);
}

export function distanceText(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}
