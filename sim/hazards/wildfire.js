// Wildfire, United States: a fictional fire in a Sierra-foothill-like county. A growing ellipse drifts downwind;
// roads close when flames reach them, evacuation zones escalate, shelters fill. Official situation reports follow
// the ICS-209 incident status summary pattern (numeric fields plus free-text remarks).
import { makeRng } from '../rng.js';
import { MIN, HOUR, TICK, DEG, ACRE, Series, projector, ring, entityFactory, makeWorld, simulateShelters } from '../kit.js';

export const defaults = {
  duration_hours: 48, final_area_acres: 18000, zones: 8, roads: 12, shelters: 4,
  citizen_reports: 40
};

const ZONE_NAMES = ['Pine Hollow', 'Oak Meadow', 'Cedar Flats', 'Sutter Heights', 'Mill Creek', 'Granite Bluff', 'Hawk Ridge', 'Willow Bend', 'Fox Canyon', 'Manzanita Flat', 'Quail Run', 'Stone Gate'];
const ROAD_NAMES = ['Ridge Road', 'Mill Creek Road', 'Old Mine Road', 'Canyon Road', 'Lakeview Drive', 'Quarry Road', 'Forest Service Road 12', 'Bridge Street', 'Sawmill Road', 'Hillcrest Avenue', 'Creekside Lane', 'Summit Highway', 'Orchard Road', 'Pioneer Trail'];
const SHELTER_NAMES = ['Valley High School gym', 'Community center', 'Fairgrounds hall', 'Church of the Valley', 'Recreation center', 'Library annex'];

export function build(p, seed, endMs, runKey) {
  const r = makeRng(seed, 'world');
  const H = p.duration_hours, N = Math.round(H * 12), t0 = endMs - H * HOUR;
  const toLL = projector(38.6, -120.6); // arbitrary fictional site
  const entities = [], add = entityFactory(runKey, entities), series = new Series();

  const theta = r.range(0, 2 * Math.PI);
  const ratio = r.range(2, 3.2), area = p.final_area_acres * ACRE;
  const b = Math.sqrt(area / (Math.PI * ratio)), a = ratio * b;
  const tmid = H * r.range(0.35, 0.5), tau = H * 0.12;
  const sig = x => 1 / (1 + Math.exp(-x)), s0 = sig(-tmid / tau), s1 = sig((H - tmid) / tau);
  const growth = h => 0.015 + 0.985 * Math.max(0, (sig((h - tmid) / tau) - s0) / (s1 - s0));
  const shape = h => { const f = Math.sqrt(growth(h)); return { f, a: a * f, b: b * f, cx: Math.cos(theta) * a * f * 0.5, cy: Math.sin(theta) * a * f * 0.5 }; };
  const rn = (x, y, e) => { const dx = x - e.cx, dy = y - e.cy; return Math.hypot((dx * Math.cos(theta) + dy * Math.sin(theta)) / e.a, (-dx * Math.sin(theta) + dy * Math.cos(theta)) / e.b); };
  const tc0 = H * 0.3, tc100 = H * r.range(0.88, 1.05);
  const contAt = h => { const x = Math.min(1, Math.max(0, (h - tc0) / (tc100 - tc0))); return Math.min(100, Math.round(100 * Math.pow(x, 1.15) / 5) * 5); };
  let hc50 = Infinity, hc70 = Infinity;
  for (let i = 0; i <= N; i++) { const h = i * TICK / HOUR, c = contAt(h); if (hc50 === Infinity && c >= 50) hc50 = h; if (hc70 === Infinity && c >= 70) hc70 = h; }
  hc50 = Math.min(hc50, H * 0.95); hc70 = Math.min(hc70, H * 0.97);

  const fire = add('fire', 0, 'hazard_event', 'Cedar Ridge Fire (simulated)', { type: 'Point', coordinates: toLL(0, 0) });
  const zoneNames = r.shuffle(ZONE_NAMES);
  const zones = Array.from({ length: p.zones }, (_, i) => {
    const ang = (i / p.zones) * 2 * Math.PI + r.range(-0.25, 0.25), dist = r.range(2500, 13000);
    const x = Math.cos(ang) * dist, y = Math.sin(ang) * dist;
    return { ...add('zone', i, 'evacuation_zone', `${zoneNames[i] ?? `Zone ${i + 1}`} zone`, ring(toLL, x, y, 1800)), x, y };
  });
  const roadNames = r.shuffle(ROAD_NAMES);
  const roads = Array.from({ length: p.roads }, (_, i) => {
    const phi = r.range(0, 2 * Math.PI);
    const pts = r.chance(0.55)
      ? [1500, 6500 + r.range(-800, 800), r.range(8000, 15000)].map(d => { const ang = phi + r.range(-0.08, 0.08); return [Math.cos(ang) * d, Math.sin(ang) * d]; })
      : [0, 1, 2].map(k => { const d = r.range(4000, 10000), ang = phi + k * r.range(0.12, 0.3); return [Math.cos(ang) * d, Math.sin(ang) * d]; });
    const samples = [];
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < 4; s++) samples.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * s / 4, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * s / 4]);
    samples.push(pts.at(-1));
    return { ...add('road', i, 'road', roadNames[i] ?? `Road ${i + 1}`, { type: 'LineString', coordinates: pts.map(q => toLL(q[0], q[1])) }), samples, reopen: hc50 + r.range(2, 8) };
  });
  const shelterNames = r.shuffle(SHELTER_NAMES);
  const shelters = Array.from({ length: p.shelters }, (_, i) => {
    const ang = theta + Math.PI + r.range(-1.2, 1.2), dist = r.range(12000, 20000);
    return { ...add('shelter', i, 'shelter', shelterNames[i] ?? `Shelter ${i + 1}`, { type: 'Point', coordinates: toLL(Math.cos(ang) * dist, Math.sin(ang) * dist) }), cap0: r.int(120, 400), share: r.range(0.6, 1.4), openDelay: r.range(20, 60) * MIN };
  });

  const sevOf = { none: 0, warning: 1, order: 2 };
  const maxSev = new Map(zones.map(z => [z.key, 0])), lift = new Map(zones.map(z => [z.key, hc70 + r.range(1, 6)]));
  const ordersAt = []; let firstOrder = null;
  for (let i = 0; i <= N; i++) {
    const h = i * TICK / HOUR, e = shape(h);
    series.push(fire.key, 'fire_area_acres', i, Math.round(Math.PI * e.a * e.b / ACRE / 10) * 10);
    series.push(fire.key, 'containment_percent', i, contAt(h));
    for (const road of roads) {
      const m = Math.min(...road.samples.map(q => rn(q[0], q[1], e)));
      let st = m <= 1 ? 'blocked' : m <= 1.25 ? 'restricted' : 'open';
      if (h >= road.reopen + 3) st = 'open'; else if (h >= road.reopen && st === 'blocked') st = 'restricted';
      series.push(road.key, 'accessibility', i, st);
    }
    let orders = 0;
    for (const z of zones) {
      const d = rn(z.x, z.y, e), now = d <= 1.15 ? 'order' : d <= 1.9 ? 'warning' : 'none';
      maxSev.set(z.key, Math.max(maxSev.get(z.key), sevOf[now]));
      const sev = maxSev.get(z.key), st = h >= lift.get(z.key) && sev > 0 ? 'lifted' : ['none', 'warning', 'order'][sev];
      if (st === 'order') orders++;
      series.push(z.key, 'evacuation_status', i, st);
    }
    ordersAt.push(orders);
    if (firstOrder === null && orders > 0) firstOrder = i * TICK;
  }
  simulateShelters(series, shelters, ordersAt, firstOrder, N);

  const extentAt = ms => {
    const e = shape(Math.max(0, (ms - t0) / HOUR));
    return { type: 'Polygon', coordinates: [Array.from({ length: 37 }, (_, k) => { const f = 2 * Math.PI * (k % 36) / 36, u = e.a * Math.cos(f), v = e.b * Math.sin(f); return toLL(e.cx + u * Math.cos(theta) - v * Math.sin(theta), e.cy + u * Math.sin(theta) + v * Math.cos(theta)); })] };
  };
  const compass = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'][Math.round(((theta / DEG) % 360) / 45) % 8];
  return makeWorld({
    runKey, t0, N, entities, series, extentAt, shelters: shelters.map(s => s.key),
    inventory: [{ entity: fire.key, variable: 'fire_area_acres' }, { entity: fire.key, variable: 'containment_percent' },
      ...zones.map(z => ({ entity: z.key, variable: 'evacuation_status' })), ...roads.map(x => ({ entity: x.key, variable: 'accessibility' })),
      ...shelters.flatMap(s => [{ entity: s.key, variable: 'capacity_remaining' }, { entity: s.key, variable: 'operational_status' }])],
    headline: [{ entity: fire.key, variable: 'fire_area_acres' }, { entity: fire.key, variable: 'containment_percent' }],
    statuses: [...zones.map(z => ({ entity: z.key, variable: 'evacuation_status', med: 15, coverage: 1 })),
      ...roads.map(x => ({ entity: x.key, variable: 'accessibility', med: 25, coverage: 0.85 }))],
    profile: {
      hazard: 'wildfire', hazard_type: 'wildfire', region: 'United States (fictional foothill county)', time_zone: 'America/Los_Angeles',
      incident: { name: 'Cedar Ridge Fire', description: 'Simulated wildfire, United States. Fictional places and people.' },
      orgs: {
        official: ['sim-us-county-eoc', 'County emergency operations (simulated)'], facility: ['sim-us-shelter-ops', 'Shelter operators (simulated)'],
        sitrep: ['sim-us-incident-command', 'Incident command team (simulated)'], community: ['sim-us-community', 'Community reporters (simulated)'],
        media: ['sim-us-media-social', 'News and social posts (simulated)']
      },
      titles: { official: 'County emergency operations feed', facility: 'Shelter operator updates', sitrep_fields: 'ICS-209 incident status summary (fields)',
        sitrep_narrative: 'ICS-209 remarks (free text, extracted)', citizen: 'Community observations', news: 'News and social posts' },
      timing: { headlineEveryMin: 180, headlineLagMin: 40, reaffirmHours: 4, sitrep: { form: 'ICS-209 (simulated)', intervalH: 12, firstH: [4, 8], lagH: [2, 5] } },
      projection: () => `Continued growth toward the ${compass} is expected under current winds; structure protection and containment lines remain the priority.`
    }
  });
}
