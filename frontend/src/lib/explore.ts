import type { Evidence, Freshness, IncidentSummary, Overview, GeoJsonGeometry } from '@/api/types/workspace';

export interface IncidentHotspot {
  id: string;
  incident_key: string;
  name: string;
  hazard_type: string;
  lat: number;
  lng: number;
  timestamp: string | null;
  time_zone: string;
  source: string | null;
  review_state: Evidence['review_state'] | null;
  freshness: string | null;
  data_mode: IncidentSummary['data_mode'] | 'demo';
}

type Position = [number, number];

function positionsFrom(value: unknown, out: Position[] = []): Position[] {
  if (!Array.isArray(value)) return out;
  if (typeof value[0] === 'number' && typeof value[1] === 'number') {
    const [lng, lat] = value;
    if (Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90) out.push([lng, lat]);
    return out;
  }
  for (const child of value) positionsFrom(child, out);
  return out;
}

/** Spherical centroid of GeoJSON geometry coordinates; handles lines and polygons across the date line. */
export function geometryCentroid(geometries: Array<GeoJsonGeometry | null>): { lat: number; lng: number } | null {
  const points = geometries.flatMap(geometry => geometry ? positionsFrom(geometry.coordinates) : []);
  if (!points.length) return null;
  let x = 0, y = 0, z = 0;
  for (const [lng, lat] of points) {
    const phi = lat * Math.PI / 180, theta = lng * Math.PI / 180;
    x += Math.cos(phi) * Math.cos(theta);
    y += Math.cos(phi) * Math.sin(theta);
    z += Math.sin(phi);
  }
  x /= points.length; y /= points.length; z /= points.length;
  const lng = Math.atan2(y, x) * 180 / Math.PI;
  const lat = Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI;
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

export function hotspotsFromOverviews(incidents: IncidentSummary[], overviews: Map<string, Overview>): IncidentHotspot[] {
  return incidents.flatMap(incident => {
    const overview = overviews.get(incident.incident_key);
    if (!overview) return [];
    const center = geometryCentroid(overview.entities.map(entity => entity.geometry));
    if (!center) return [];
    const latestEvidence = overview.evidence
      .filter(item => item.observed_end !== null && Number.isFinite(Date.parse(item.observed_end)))
      .sort((a, b) => Date.parse(b.observed_end!) - Date.parse(a.observed_end!))[0];
    const freshnessCounts = new Map<Freshness, number>();
    overview.cards.forEach(card => freshnessCounts.set(card.freshness, (freshnessCounts.get(card.freshness) ?? 0) + 1));
    const freshness = [...freshnessCounts]
      .map(([state, count]) => `${count} ${state.replaceAll('_', ' ')}`)
      .join(' · ') || null;
    return [{
      id: incident.incident_key,
      incident_key: incident.incident_key,
      name: incident.name,
      hazard_type: incident.hazard_type,
      lat: center.lat,
      lng: center.lng,
      timestamp: latestEvidence?.observed_end ?? null,
      time_zone: overview.time_zone,
      source: latestEvidence?.source ?? null,
      review_state: latestEvidence?.review_state ?? null,
      freshness,
      data_mode: incident.data_mode
    }];
  });
}

/**
 * Keep the known global-view scenarios visible when their incident has no mapped
 * entity geometry yet. These are approximate event/coverage centers, not sourced
 * observation locations; any real overview geometry takes precedence.
 */
export function hotspotsWithScenarioFallbacks(
  incidents: IncidentSummary[],
  mappedHotspots: IncidentHotspot[]
): IncidentHotspot[] {
  const mapped = new Map(mappedHotspots.map(hotspot => [hotspot.incident_key, hotspot]));
  const scenarioCenters: Array<{ match: (key: string, name: string) => boolean; lat: number; lng: number }> = [
    { match: (key, name) => key.includes('demo-flood') || name.includes('demo flood'), lat: 0.105, lng: 0.103 },
    { match: (key, name) => key.includes('eaton-fire') || name.includes('eaton fire'), lat: 34.20, lng: -118.14 },
    { match: (key, name) => key.includes('tohoku-2011-earthquake') || name.includes('tohoku 2011 earthquake'), lat: 38.32, lng: 142.37 },
    { match: (key, name) => key.includes('tohoku-2011-tsunami') || name.includes('tohoku 2011 tsunami'), lat: 38.25, lng: 141.50 },
    { match: (key, name) => (key.includes('interagency') && key.includes('wildfire')) || (name.includes('interagency') && name.includes('wildfire')), lat: 39.50, lng: -98.35 }
  ];

  for (const incident of incidents) {
    if (mapped.has(incident.incident_key)) continue;
    const key = incident.incident_key.toLowerCase();
    const name = incident.name.toLowerCase();
    const center = scenarioCenters.find(candidate => candidate.match(key, name));
    if (!center) continue;
    mapped.set(incident.incident_key, {
      id: incident.incident_key,
      incident_key: incident.incident_key,
      name: incident.name,
      hazard_type: incident.hazard_type,
      lat: center.lat,
      lng: center.lng,
      timestamp: null,
      time_zone: 'UTC',
      source: null,
      review_state: null,
      freshness: null,
      data_mode: incident.data_mode
    });
  }

  return incidents.flatMap(incident => {
    const hotspot = mapped.get(incident.incident_key);
    return hotspot ? [hotspot] : [];
  });
}

