// Everything the map draws, worked out from the evidence picture. Pure functions, no map library, so each rule is testable.
//
// Two colour modes that never share a scale (a rule inherited from the product's design guidelines):
//   evidence  how current the newest report is (fresh ... far past its limit, unreviewed, none)
//   hazard    how serious the reported condition is (a violet scale, deliberately not the evidence colours)
// Physical overlays are drawn from reported values only: a wildfire's reported area as a circle of that area, river and wave
// readings as circles sized by the reading. Nothing is simulated beyond what a report said, and the map says so.
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { Card, Entity, GeoJsonGeometry } from '@/api/types/workspace';
import { BUCKET_ORDER, bucketOf, representativePoint, type Bucket } from './spatial';
import type { LngLat } from './geo';

export type ColourBy = 'evidence' | 'hazard';

export const EVIDENCE_COLOUR: Record<Bucket, string> = {
  fresh: '#10b981', aging: '#f59e0b', stale: '#ef4444', old: '#b91c1c',
  unconfirmed: '#38bdf8', untimed: '#a78bfa', unruled: '#a1a1aa', none: '#71717a'
};
export const NOT_TRACKED = '#52525b';

/**
 * How serious a reported level is, low to high. Values not listed (such as "cancelled" or "lifted") are shown as neutral:
 * an ended warning is not a milder warning. Variables not listed here are simply not drawn as hazard levels.
 */
export const SEVERITY_SCALES: Record<string, string[]> = {
  tsunami_warning_level: ['none', 'advisory', 'warning', 'major_warning'],
  flood_warning_level: ['none', 'watch', 'warning', 'severe'],
  evacuation_status: ['none', 'warning', 'order']
};
export const HAZARD_COLOURS = ['#6b7280', '#f5d0fe', '#e879f9', '#c026d3', '#86198f'];
export const HAZARD_NEUTRAL = '#9ca3af';

/** Readings drawn as circles sized by the value. `scale` is pixels per unit; sizes are capped so one outlier cannot cover the map. */
export const READING_SPECS: Record<string, { label: string; unit: string; colour: string; base: number; scale: number }> = {
  gauge_height: { label: 'River level', unit: 'm', colour: '#38bdf8', base: 8, scale: 3 },
  wave_height_m: { label: 'Wave height', unit: 'm', colour: '#22d3ee', base: 8, scale: 4 }
};
const MAX_READING_PX = 46;

export const FIRE_AREA_VARIABLE = 'fire_area_acres';
const SQUARE_METRES_PER_ACRE = 4046.8564224;

export const acresToRadiusMeters = (acres: number): number => Math.sqrt((acres * SQUARE_METRES_PER_ACRE) / Math.PI);

const EARTH_RADIUS_M = 6371008.8;
/** A circle on the ground as a polygon, so it keeps its real size when the map is zoomed. */
export function circlePolygon(center: LngLat, radiusMeters: number, steps = 72): Polygon {
  const [lng, lat] = center;
  const latRad = (lat * Math.PI) / 180;
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const dLat = (radiusMeters / EARTH_RADIUS_M) * Math.cos(bearing);
    const dLng = (radiusMeters / (EARTH_RADIUS_M * Math.cos(latRad))) * Math.sin(bearing);
    ring.push([lng + (dLng * 180) / Math.PI, lat + (dLat * 180) / Math.PI]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

const worstBucket = (cards: Card[]): Bucket | null => {
  if (!cards.length) return null;
  const present = new Set(cards.map(bucketOf));
  return BUCKET_ORDER.find(b => present.has(b)) ?? null;
};

/** The reported level of a hazard variable for one place, or null. Only an accepted report counts as the level. */
export function hazardLevel(cards: Card[]): { variable: string; value: string; rank: number | null } | null {
  for (const card of cards) {
    const scale = SEVERITY_SCALES[card.variable_key];
    const value = card.current?.value_text;
    if (!scale || !value) continue;
    const rank = scale.indexOf(value);
    return { variable: card.variable_key, value, rank: rank >= 0 ? rank : null };
  }
  return null;
}

export const hazardColour = (rank: number | null): string => (rank === null ? HAZARD_NEUTRAL : HAZARD_COLOURS[Math.min(rank, HAZARD_COLOURS.length - 1)] as string);

export interface MapPoint {
  entity_key: string;
  name: string;
  entity_type: string;
  lngLat: LngLat;
  colour: string;
  /** Plain-words state, shown in the popup and used as the marker's accessible name. */
  state: string;
  disputed: boolean;
}

export interface Reading { entity_key: string; name: string; lngLat: LngLat; label: string; value: number; unit: string; colour: string; radiusPx: number; unreviewed: boolean }
export interface FireArea { entity_key: string; name: string; lngLat: LngLat; acres: number; radiusMeters: number; unreviewed: boolean }

export interface MapModel {
  zones: FeatureCollection;
  roads: FeatureCollection;
  water: FeatureCollection;
  points: MapPoint[];
  fires: FeatureCollection;
  fireAreas: FireArea[];
  readings: Reading[];
  heat: FeatureCollection;
  /** One point per place whose reports disagree: the map pulses a ring there. */
  pulses: FeatureCollection;
  /** [west, south, east, north] of the affected places (everything except a hazard's origin, which can be far offshore), or null. */
  bounds: [number, number, number, number] | null;
  /** The same, including the hazard's origin, so the view can be widened to show it. Null when there is no origin outside `bounds`. */
  widerBounds: [number, number, number, number] | null;
  /** Entity types present, for the legend. */
  types: string[];
}

const BUCKET_TEXT: Record<Bucket, string> = {
  none: 'no usable report', old: 'far past its freshness limit', stale: 'past its freshness limit', unconfirmed: 'reported, not yet reviewed',
  untimed: 'reported, time unknown', unruled: 'no limit set', aging: 'approaching its limit', fresh: 'well inside its limit'
};

const feature = <G extends GeoJsonGeometry | Point | Polygon | LineString>(geometry: G, properties: Record<string, unknown>): Feature => ({ type: 'Feature', geometry: geometry as never, properties });
const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });

export function boundsOf(geometries: (GeoJsonGeometry | null)[]): [number, number, number, number] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
    else if (Array.isArray(c)) c.forEach(visit);
  };
  for (const g of geometries) if (g) visit(g.coordinates);
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

export interface BuildOptions {
  entities: Entity[];
  cards: Card[];
  colourBy: ColourBy;
  /** Replaces the colour bucket for specific entities (the zone view colours a zone by everything inside it). */
  bucketOverride?: Record<string, Bucket>;
}

export function buildMapModel({ entities, cards, colourBy, bucketOverride = {} }: BuildOptions): MapModel {
  const cardsOf = new Map<string, Card[]>();
  for (const card of cards) (cardsOf.get(card.entity_key) ?? cardsOf.set(card.entity_key, []).get(card.entity_key)!).push(card);

  const model: MapModel = { zones: fc([]), roads: fc([]), water: fc([]), points: [], fires: fc([]), fireAreas: [], readings: [], heat: fc([]), pulses: fc([]), bounds: null, widerBounds: null, types: [] };
  const zones: Feature[] = [], roads: Feature[] = [], water: Feature[] = [], heat: Feature[] = [], pulses: Feature[] = [];

  for (const entity of entities) {
    if (!entity.geometry) continue;
    const mine = cardsOf.get(entity.entity_key) ?? [];
    const bucket = bucketOverride[entity.entity_key] ?? worstBucket(mine);
    const level = hazardLevel(mine);
    const colour = colourBy === 'hazard'
      ? (level ? hazardColour(level.rank) : NOT_TRACKED)
      : (bucket ? EVIDENCE_COLOUR[bucket] : NOT_TRACKED);
    const disputed = mine.some(c => c.comparison?.kind === 'disagreement');
    const state = colourBy === 'hazard'
      ? (level ? `${level.value.replaceAll('_', ' ')} (reported)` : 'no hazard level reported')
      : (bucket ? BUCKET_TEXT[bucket] : 'not tracked');
    const props = { entity_key: entity.entity_key, name: entity.name, entity_type: entity.entity_type, colour, state, stale: bucket === 'stale' || bucket === 'old' || bucket === 'none' ? 1 : 0, disputed: disputed ? 1 : 0 };

    const type = entity.geometry.type;
    if (type === 'Polygon' || type === 'MultiPolygon') zones.push(feature(entity.geometry, props));
    else if (type === 'LineString' || type === 'MultiLineString') (entity.entity_type === 'water_body' ? water : roads).push(feature(entity.geometry, props));

    const point = representativePoint(entity.geometry);
    if (point) {
      if (type === 'Point') model.points.push({ entity_key: entity.entity_key, name: entity.name, entity_type: entity.entity_type, lngLat: point, colour, state, disputed });
      if (disputed) pulses.push(feature({ type: 'Point', coordinates: point }, { name: entity.name }));
      const weight = mine.reduce((sum, c) => sum + c.evidence_count, 0);
      if (weight > 0) heat.push(feature({ type: 'Point', coordinates: point }, { weight: Math.min(weight, 40) }));
    }

    // Physical overlays, from what the reports said.
    for (const card of mine) {
      const report = card.current ?? card.latest_report;
      const value = report?.value_num;
      if (value === null || value === undefined || !point) continue;
      const unreviewed = !card.current;
      const spec = READING_SPECS[card.variable_key];
      if (spec) {
        model.readings.push({ entity_key: entity.entity_key, name: entity.name, lngLat: point, label: spec.label, value, unit: spec.unit, colour: spec.colour, radiusPx: Math.min(MAX_READING_PX, spec.base + Math.max(0, value) * spec.scale), unreviewed });
      }
      if (card.variable_key === FIRE_AREA_VARIABLE && value > 0) {
        model.fireAreas.push({ entity_key: entity.entity_key, name: entity.name, lngLat: point, acres: value, radiusMeters: acresToRadiusMeters(value), unreviewed });
      }
    }
  }

  model.zones = fc(zones); model.roads = fc(roads); model.water = fc(water); model.heat = fc(heat); model.pulses = fc(pulses);
  model.fires = fc(model.fireAreas.map(f => feature(circlePolygon(f.lngLat, f.radiusMeters), { name: f.name, acres: f.acres, unreviewed: f.unreviewed ? 1 : 0 })));
  const located = entities.filter(e => e.geometry);
  const fireCircles = model.fireAreas.map(f => circlePolygon(f.lngLat, f.radiusMeters) as unknown as GeoJsonGeometry);
  const affected = located.filter(e => e.entity_type !== 'hazard_event').map(e => e.geometry);
  const everything = boundsOf([...located.map(e => e.geometry), ...fireCircles]);
  // A wildfire's circle is part of the picture; a far-off epicentre is not, so it must not shrink the places to specks.
  model.bounds = boundsOf(affected.length ? [...affected, ...fireCircles] : located.map(e => e.geometry)) ?? everything;
  const contains = (outer: [number, number, number, number] | null, inner: [number, number, number, number] | null) =>
    !outer || !inner || (inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3]);
  model.widerBounds = contains(model.bounds, everything) ? null : everything;
  model.types = [...new Set(located.map(e => e.entity_type))].sort();
  return model;
}
