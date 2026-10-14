// Shared building blocks for every hazard module: time constants, geometry helpers, and the run-length
// "truth" series that sources are later scored against.
export const MIN = 60e3, HOUR = 3600e3, TICK = 5 * MIN;
export const DEG = Math.PI / 180, ACRE = 4046.8564224;
export const VOCAB = {
  accessibility: ['open', 'restricted', 'blocked'],
  evacuation_status: ['none', 'warning', 'order', 'lifted'],
  operational_status: ['open', 'closed', 'full_intake_paused'],
  tsunami_warning_level: ['none', 'advisory', 'warning', 'major_warning', 'cancelled'],
  flood_warning_level: ['none', 'watch', 'warning', 'severe', 'cleared'],
  river_trend: ['rising', 'steady', 'falling']
};

// Local metres (x east, y north) -> [lon, lat] around a fictional site. Good to a few metres at these scales.
export function projector(lat0, lon0) {
  return (x, y) => [Number((lon0 + x / (111320 * Math.cos(lat0 * DEG))).toFixed(6)), Number((lat0 + y / 110540).toFixed(6))];
}
export const ring = (toLL, x, y, rad, n = 16) => ({
  type: 'Polygon',
  coordinates: [Array.from({ length: n + 1 }, (_, k) => toLL(x + rad * Math.cos(2 * Math.PI * (k % n) / n), y + rad * Math.sin(2 * Math.PI * (k % n) / n)))]
});

// Entities get stable, run-scoped keys like "sim-wildfire-rich-s42-road-03".
export function entityFactory(runKey, list) {
  return (kind, i, type, name, geometry, attrs = {}) => {
    const e = { key: `${runKey}-${kind}-${String(i + 1).padStart(2, '0')}`, type, name, geometry, attrs: { simulated: true, ...attrs } };
    list.push(e);
    return e;
  };
}

export class Series {
  constructor() { this.raw = new Map(); }
  push(entity, variable, i, value) {
    const k = `${entity}|${variable}`;
    if (!this.raw.has(k)) this.raw.set(k, []);
    this.raw.get(k).push([i, value]);
  }
  // Keep only value changes; every segment says [from, to) and what was true.
  compress(t0, tEnd) {
    const segments = new Map();
    for (const [k, list] of this.raw) {
      const segs = [];
      for (const [i, v] of list) { if (segs.length && segs.at(-1).value === v) continue; segs.push({ from: t0 + i * TICK, value: v }); }
      segs.forEach((s, n) => { s.to = n + 1 < segs.length ? segs[n + 1].from : tEnd + TICK; });
      segments.set(k, segs);
    }
    return segments;
  }
}

// Turns a hazard module's raw output into the world the source generators and the loader consume.
export function makeWorld({ runKey, t0, N, entities, series, inventory, headline, statuses, shelters, profile, extentAt = null }) {
  const tEnd = t0 + N * TICK, segments = series.compress(t0, tEnd);
  const valueAt = (entity, variable, ms) => {
    const segs = segments.get(`${entity}|${variable}`);
    if (!segs) return undefined;
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (segs[mid].from <= ms) lo = mid; else hi = mid - 1; }
    return segs[lo].value;
  };
  const changes = (entity, variable) => (segments.get(`${entity}|${variable}`) ?? []).slice(1).map(s => ({ at: s.from, value: s.value }));
  return { runKey, t0, tEnd, entities, segments, valueAt, changes, inventory, headline, statuses, shelters, profile, extentAt, byKey: new Map(entities.map(e => [e.key, e])) };
}

// Shelters fill as people are ordered out: shared by every hazard so capacity behaves the same way.
export function simulateShelters(series, shelters, ordersAt, firstOrderMs, N, { ratePerZoneHour = 22, openDelayMin = [20, 60] } = {}) {
  for (const s of shelters) {
    let arrived = 0;
    const openAt = firstOrderMs === null ? Infinity : firstOrderMs + s.openDelay;
    for (let i = 0; i <= N; i++) {
      const ms = i * TICK;
      if (ms >= openAt) arrived += ordersAt[i] * ratePerZoneHour * s.share * (TICK / HOUR) / Math.max(1, shelters.length / 2);
      const cap = Math.max(0, Math.round(s.cap0 - arrived));
      series.push(s.key, 'capacity_remaining', i, cap);
      series.push(s.key, 'operational_status', i, ms < openAt ? 'closed' : cap === 0 ? 'full_intake_paused' : 'open');
    }
  }
}
