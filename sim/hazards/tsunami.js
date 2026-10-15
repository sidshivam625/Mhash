// Tsunami, Japan: a fictional offshore earthquake along a fictional Pacific coast. Waves arrive minutes after
// the quake (distance / speed), warnings escalate then are downgraded and cancelled, tide gauges record decaying
// oscillations, low coastal roads go under water. The information picture changes fast at first, then slowly.
import { makeRng } from '../rng.js';
import { MIN, HOUR, TICK, Series, projector, ring, entityFactory, makeWorld, simulateShelters } from '../kit.js';

export const defaults = {
  duration_hours: 36, zones: 8, roads: 10, shelters: 4, stations: 3, peak_height_m: null,
  citizen_reports: 50
};

const ZONE_NAMES = ['Aoba-hama', 'Kita-zaki', 'Minato-cho', 'Shirasuna', 'Tsubaki-ura', 'Higashi-nagisa', 'Hamanasu', 'Iwai-cho', 'Sakae-machi', 'Kamome-ura', 'Otsuki-hama', 'Nagare-cho'];
const ROAD_NAMES = ['Coastal Route 1', 'Harbor Road', 'Seaside Bypass', 'Route 6 connector', 'Port Access Road', 'Fishery Road', 'Hillside Road', 'Bridge on Route 3', 'Station Avenue', 'Tunnel approach on Route 9', 'Lighthouse Road', 'Ferry Terminal Road'];
const SHELTER_NAMES = ['Aoba elementary school gym', 'Municipal gymnasium', 'Hillside community center', 'Junior high school gym', 'Prefectural high school gym', 'Town hall annex'];
const TIER = ['none', 'advisory', 'warning', 'major_warning'];
const tierOf = h => h >= 5 ? 3 : h >= 3 ? 2 : h >= 1 ? 1 : 0;

export function build(p, seed, endMs, runKey) {
  const r = makeRng(seed, 'world');
  const H = p.duration_hours, N = Math.round(H * 12), t0 = endMs - H * HOUR, tq = t0 + 10 * MIN;
  const toLL = projector(38.5, 141.6); // fictional coastline; x east (offshore), y north
  const entities = [], add = entityFactory(runKey, entities), series = new Series();
  const peak = p.peak_height_m ?? r.range(5, 12), speed = r.range(80, 110);
  const xs = r.range(110000, 170000), ys = r.range(-12000, 12000);
  add('quake', 0, 'hazard_event', 'Offshore earthquake (simulated)', { type: 'Point', coordinates: toLL(xs, ys) });
  const at = y => { const d = Math.hypot(xs, y - ys); return { arrival: tq + d / speed * 1000, peak: Math.max(0.25 * peak, peak * Math.exp(-Math.pow((y - ys) / 30000, 2)) * r.range(0.75, 1.2)) }; };

  const zoneNames = r.shuffle(ZONE_NAMES);
  const zones = Array.from({ length: p.zones }, (_, i) => {
    const y = -28000 + (56000 * i) / Math.max(1, p.zones - 1) + r.range(-1500, 1500), x = -r.range(300, 1500);
    const w = at(y), elev = r.range(1.5, 7), inundated = w.peak > elev;
    const pred = w.peak * r.range(0.7, 1.3), t1 = tierOf(pred), tTrue = tierOf(w.peak);
    const issue = tq + r.range(3, 7) * MIN, upgrade = issue + r.range(15, 40) * MIN;
    const events = [[issue, t1]];
    if (tTrue > t1) events.push([upgrade, tTrue]);
    const top = Math.max(t1, tTrue);
    if (top >= 2) events.push([tq + r.range(5, 8) * HOUR, 2]);
    if (top >= 1) events.push([tq + r.range(10, 14) * HOUR, 1]);
    const cancel = tq + r.range(20, 28) * HOUR;
    return { ...add('zone', i, 'evacuation_zone', `${zoneNames[i] ?? `Town ${i + 1}`} district`, ring(toLL, x, y, 1500)),
      x, y, arrival: w.arrival, peak: w.peak, elev, inundated, events, cancel, lift: cancel + r.range(30, 180) * MIN, top };
  });
  const levelAt = (z, ms) => {
    if (z.top === 0) return 'none';
    if (ms >= z.cancel) return 'cancelled';
    let tier = 0;
    for (const [t, v] of z.events) if (ms >= t) tier = v;
    return TIER[tier];
  };
  const evacAt = (z, ms) => {
    if (z.top === 0) return 'none';
    const issued = z.events[0][0];
    if (ms >= z.lift) return 'lifted';
    if (ms < issued + 2 * MIN) return 'none';
    let tier = 0;
    for (const [t, v] of z.events) if (ms >= t + 2 * MIN) tier = v;
    return tier >= 2 ? 'order' : tier === 1 ? 'warning' : 'none';
  };

  const roadNames = r.shuffle(ROAD_NAMES);
  const roads = Array.from({ length: p.roads }, (_, i) => {
    const z = zones[r.int(0, zones.length - 1)], y0 = z.y + r.range(-1500, 1500);
    const pts = [[200, y0], [-3000, y0 + r.range(-1500, 1500)], [-8000, y0 + r.range(-3000, 3000)]];
    return { ...add('road', i, 'road', roadNames[i] ?? `Road ${i + 1}`, { type: 'LineString', coordinates: pts.map(q => toLL(q[0], q[1])) }), zone: z, clear: z.arrival + r.range(4, 30) * HOUR, reopenDelay: r.range(30, 120) * MIN };
  });
  const stations = Array.from({ length: p.stations }, (_, i) => {
    const y = -20000 + (40000 * i) / Math.max(1, p.stations - 1) + r.range(-2000, 2000), w = at(y);
    return { ...add('station', i, 'station', `${zoneNames[i] ?? `Port ${i + 1}`} tide gauge`, { type: 'Point', coordinates: toLL(300, y) }), arrival: w.arrival, peak: w.peak, T: r.range(25, 40) * MIN, tau: r.range(4, 7) * HOUR };
  });
  const shelterNames = r.shuffle(SHELTER_NAMES);
  const shelters = Array.from({ length: p.shelters }, (_, i) => ({
    ...add('shelter', i, 'shelter', shelterNames[i] ?? `Shelter ${i + 1}`, { type: 'Point', coordinates: toLL(-r.range(3000, 8000), -22000 + (44000 * i) / Math.max(1, p.shelters - 1) + r.range(-2000, 2000)) }),
    cap0: r.int(150, 450), share: r.range(0.6, 1.4), openDelay: r.range(5, 20) * MIN
  }));

  const ordersAt = []; let firstOrder = null;
  for (let i = 0; i <= N; i++) {
    const ms = t0 + i * TICK;
    let orders = 0;
    for (const z of zones) {
      const ev = evacAt(z, ms);
      if (ev === 'order') orders++;
      series.push(z.key, 'evacuation_status', i, ev);
      series.push(z.key, 'tsunami_warning_level', i, levelAt(z, ms));
    }
    for (const x of roads) {
      const z = x.zone, order = z.events[0][0] + 2 * MIN;
      let st = 'open';
      if (z.top >= 2 && ms >= order) st = 'restricted';
      if (z.inundated && ms >= z.arrival) st = 'blocked';
      if (z.inundated && ms >= x.clear) st = 'restricted';
      if (ms >= Math.max(z.lift, x.clear) + x.reopenDelay) st = 'open';
      series.push(x.key, 'accessibility', i, st);
    }
    for (const s of stations) {
      const dt = ms - s.arrival;
      series.push(s.key, 'wave_height_m', i, dt < 0 ? 0 : Math.round(s.peak * Math.exp(-dt / s.tau) * Math.abs(Math.cos(2 * Math.PI * dt / s.T)) * 10) / 10);
    }
    ordersAt.push(orders);
    if (firstOrder === null && orders > 0) firstOrder = i * TICK;
  }
  simulateShelters(series, shelters, ordersAt, firstOrder === null ? null : firstOrder, N, { ratePerZoneHour: 60 });

  return makeWorld({
    runKey, t0, N, entities, series, shelters: shelters.map(s => s.key),
    inventory: [...zones.flatMap(z => [{ entity: z.key, variable: 'evacuation_status' }, { entity: z.key, variable: 'tsunami_warning_level' }]),
      ...roads.map(x => ({ entity: x.key, variable: 'accessibility' })), ...stations.map(s => ({ entity: s.key, variable: 'wave_height_m' })),
      ...shelters.flatMap(s => [{ entity: s.key, variable: 'capacity_remaining' }, { entity: s.key, variable: 'operational_status' }])],
    headline: stations.map(s => ({ entity: s.key, variable: 'wave_height_m' })),
    statuses: [...zones.map(z => ({ entity: z.key, variable: 'tsunami_warning_level', med: 4, coverage: 1 })),
      ...zones.map(z => ({ entity: z.key, variable: 'evacuation_status', med: 6, coverage: 1 })),
      ...roads.map(x => ({ entity: x.key, variable: 'accessibility', med: 20, coverage: 0.85 }))],
    profile: {
      hazard: 'tsunami', hazard_type: 'tsunami', region: 'Japan (fictional Pacific coast)', time_zone: 'Asia/Tokyo',
      incident: { name: 'Offshore earthquake and tsunami', description: 'Simulated tsunami, Japan. Fictional coast, towns and agencies.' },
      orgs: {
        official: ['sim-jp-prefecture-dmo', 'Prefectural disaster management office (simulated)'], facility: ['sim-jp-shelter-ops', 'Evacuation site managers (simulated)'],
        sitrep: ['sim-jp-weather-agency', 'National weather agency, bulletin style (simulated)'], community: ['sim-jp-community', 'Resident reports (simulated)'],
        media: ['sim-jp-media-social', 'News and social posts (simulated)']
      },
      titles: { official: 'Prefectural disaster management feed', facility: 'Evacuation site updates', sitrep_fields: 'Tsunami information bulletin (observation fields)',
        sitrep_narrative: 'Tsunami information bulletin (text, extracted)', citizen: 'Resident observations', news: 'News and social posts' },
      timing: { headlineEveryMin: 20, headlineLagMin: 8, reaffirmHours: 1.5, sitrep: { form: 'Tsunami information bulletin (simulated)', intervalH: 2, firstH: [0.5, 1], lagH: [0.2, 0.6] } },
      projection: () => 'Further waves may continue for several hours. Do not return to coastal areas until warnings are cancelled.'
    }
  });
}
