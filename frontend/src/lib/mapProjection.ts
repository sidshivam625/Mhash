// Fits geographic shapes into an SVG viewBox. Equirectangular, scaled by cos(latitude) so shapes keep their
// proportions at district scale. There is no basemap: the map shows only the places the evidence is about.
import type { GeoJsonGeometry } from '@/api/types/workspace';

type Position = [number, number];

export interface Projection {
  width: number;
  height: number;
  project: (position: Position) => [number, number];
}

export function positionsOf(geometry: GeoJsonGeometry | null): Position[] {
  if (!geometry) return [];
  const walk = (value: unknown): Position[] => {
    if (!Array.isArray(value)) return [];
    if (typeof value[0] === 'number' && typeof value[1] === 'number') return [[value[0], value[1]]];
    return value.flatMap(walk);
  };
  return walk(geometry.coordinates);
}

export function fitProjection(geometries: (GeoJsonGeometry | null)[], width = 800, padding = 36): Projection | null {
  const all = geometries.flatMap(positionsOf);
  if (!all.length) return null;
  const lngs = all.map(p => p[0]), lats = all.map(p => p[1]);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs), minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const lngScale = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * lngScale, 1e-6), spanY = Math.max(maxLat - minLat, 1e-6);
  const scale = (width - 2 * padding) / spanX;
  const height = Math.round(spanY * scale + 2 * padding);
  return {
    width, height,
    project: ([lng, lat]) => [padding + (lng - minLng) * lngScale * scale, height - padding - (lat - minLat) * scale]
  };
}

/** SVG path data for a geometry; Points are drawn separately as markers. */
export function pathOf(geometry: GeoJsonGeometry, projection: Projection): string | null {
  const ring = (positions: Position[], close: boolean) =>
    positions.map((p, i) => `${i ? 'L' : 'M'}${projection.project(p).map(n => n.toFixed(1)).join(' ')}`).join(' ') + (close ? ' Z' : '');
  switch (geometry.type) {
    case 'LineString': return ring(geometry.coordinates as Position[], false);
    case 'MultiLineString': return (geometry.coordinates as Position[][]).map(line => ring(line, false)).join(' ');
    case 'Polygon': return (geometry.coordinates as Position[][]).map(r => ring(r, true)).join(' ');
    case 'MultiPolygon': return (geometry.coordinates as Position[][][]).flatMap(poly => poly.map(r => ring(r, true))).join(' ');
    default: return null;
  }
}
