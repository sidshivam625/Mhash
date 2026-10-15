// Where is the picture old? Groups the incident's tracked properties by the zone they fall in and says how current each
// zone's evidence is. Nothing here is a model: every verdict comes from the server's freshness rules, and the age bands
// are relative to the limit of the property concerned (the same bands as the heat map), not a fixed number of hours.
import type { Card, Entity, GeoJsonGeometry } from '@/api/types/workspace';
import { pointInGeometry, type LngLat } from './geo';
import { heatClass } from './insight';

/** Worst first, so the first bucket present is the zone's headline. */
export const BUCKET_ORDER = ['none', 'old', 'stale', 'unconfirmed', 'untimed', 'unruled', 'aging', 'fresh'] as const;
export type Bucket = (typeof BUCKET_ORDER)[number];

export const BUCKET_LABEL: Record<Bucket, string> = {
  none: 'No usable report',
  old: 'Far past the limit',
  stale: 'Past the limit',
  unconfirmed: 'Reported, not yet reviewed',
  untimed: 'Reported, time unknown',
  unruled: 'No limit set for this property',
  aging: 'Approaching the limit',
  fresh: 'Well inside the limit'
};

/** Which bucket a tracked property belongs in. The server decided recent or stale; we only grade how close to the limit. */
export function bucketOf(card: Card): Bucket {
  switch (card.freshness) {
    case 'recent':
    case 'stale': {
      const heat = heatClass(card.age_seconds, card.rule?.max_age_seconds ?? null);
      return heat === 'none' ? 'none' : heat;
    }
    case 'unconfirmed': return 'unconfirmed';
    case 'unknown_time': return 'untimed';
    case 'no_rule': return 'unruled';
    default: return 'none';
  }
}

type Position = [number, number];
const isPosition = (value: unknown): value is Position => Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number';

const mean = (points: Position[]): Position => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];

/** One point that stands for a place on the map: the point itself, the middle of a line, the centre of a polygon. */
export function representativePoint(geometry: GeoJsonGeometry | null): LngLat | null {
  if (!geometry) return null;
  const c = geometry.coordinates;
  switch (geometry.type) {
    case 'Point': return isPosition(c) ? [c[0], c[1]] : null;
    case 'LineString': return Array.isArray(c) && c.length ? (c[Math.floor(c.length / 2)] as Position) : null;
    case 'MultiLineString': return representativePoint({ type: 'LineString', coordinates: (c as unknown[])[0] });
    case 'Polygon': { const ring = (c as Position[][])[0]; return ring?.length ? mean(ring.slice(0, -1).length ? ring.slice(0, -1) : ring) : null; }
    case 'MultiPolygon': return representativePoint({ type: 'Polygon', coordinates: (c as unknown[])[0] });
    default: return null;
  }
}

export const isPolygonal = (geometry: GeoJsonGeometry | null): boolean => geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon';

export interface ZoneCell {
  zone: Entity;
  cards: Card[];
  counts: Record<Bucket, number>;
  /** The worst bucket present: one word for the zone. A zone with nothing tracked inside it is 'none'. */
  worst: Bucket;
  newestAgeSeconds: number | null;
  oldestAgeSeconds: number | null;
}

export interface ZoneCoverage {
  cells: ZoneCell[];
  /** Tracked properties that fall inside no zone. Shown, never dropped. */
  outside: Card[];
}

const emptyCounts = (): Record<Bucket, number> => Object.fromEntries(BUCKET_ORDER.map(b => [b, 0])) as Record<Bucket, number>;

export function buildZoneCoverage(cards: Card[], entities: Entity[], zoneType = 'evacuation_zone'): ZoneCoverage {
  const zones = entities.filter(e => e.entity_type === zoneType && isPolygonal(e.geometry));
  const claimed = new Set<Card>();
  const cells = zones.map<ZoneCell>(zone => {
    const inside = cards.filter(card => {
      if (card.entity_key === zone.entity_key) return true;
      const point = representativePoint(card.geometry);
      return point !== null && pointInGeometry(point, zone.geometry);
    });
    inside.forEach(card => claimed.add(card));
    const counts = emptyCounts();
    for (const card of inside) counts[bucketOf(card)]++;
    const ages = inside.map(c => c.age_seconds).filter((a): a is number => a !== null);
    return {
      zone, cards: inside, counts,
      worst: BUCKET_ORDER.find(b => counts[b] > 0) ?? 'none',
      newestAgeSeconds: ages.length ? Math.min(...ages) : null,
      oldestAgeSeconds: ages.length ? Math.max(...ages) : null
    };
  });
  return { cells, outside: cards.filter(card => !claimed.has(card)) };
}
