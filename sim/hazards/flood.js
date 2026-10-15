// Flood, India: a fictional monsoon river in a fictional district. Stage rises faster than it recedes, a second
// rain pulse follows, and the crest reaches downstream gauges later. Warning levels follow stage with hysteresis;
// villages and roads go under water at their own thresholds and reopen long after the water drops.
import { makeRng } from '../rng.js';
import { MIN, HOUR, TICK, Series, projector, ring, entityFactory, makeWorld, simulateShelters } from '../kit.js';

export const defaults = {
  duration_hours: 96, zones: 8, roads: 12, shelters: 4, stations: 3,
  citizen_reports: 45
};

const ZONE_NAMES = ['Rangapani', 'Kolongpar', 'Bhatiapara', 'Mainao Gaon', 'Sundarpur', 'Dhaleswar Pathar', 'Barnagar', 'Chandrapur', 'Pathsala Char', 'Nalbari Bazar', 'Haldibari', 'Teliapara'];
const ROAD_NAMES = ['District Road 14', 'Embankment road', 'Bridge No. 7 approach', 'Market road', 'School road', 'Block office road', 'Ferry ghat road', 'Link road to the highway', 'Culvert road', 'Railway crossing road', 'Panchayat road', 'Tea estate road'];
const SHELTER_NAMES = ['Relief camp at Government Primary School', 'Community hall', 'Higher Secondary School ground', 'Panchayat office', 'Relief camp at the college hostel', 'Temple compound'];
const GAUGE_PLACES = ['Bhatiapara', 'Kolongpar', 'Sundarpur', 'Mainao', 'Barnagar'];

export function build(p, seed, endMs, runKey) {
  const r = makeRng(seed, 'world');
  const H = p.duration_hours, N = Math.round(H * 12), t0 = endMs - H * HOUR;
  const toLL = projector(26.2, 91.7); // fictional district
  const entities = [], add = entityFactory(runKey, entities), series = new Series();
  const riverY = x => 1500 * Math.sin(x / 9000);
  add('river', 0, 'water_body', 'Rangapani river (simulated)', { type: 'LineString', coordinates: Array.from({ length: 21 }, (_, k) => { const x = -30000 + 3000 * k; return toLL(x, riverY(x)); }) });

  // gauges and hydrographs (stage in metres above gauge datum)
  const places = r.shuffle(GAUGE_PLACES);
  const gauges = Array.from({ length: p.stations }, (_, i) => {
    const x = -18000 + (36000 * i) / Math.max(1, p.stations - 1), base = r.range(1.5, 2.5), danger = base + r.range(5, 7);
    const peakStage = danger + r.range(-0.5, 2.5), w = H * r.range(0.1, 0.14), tp = H * r.range(0.38, 0.48) + i * r.range(5, 12);
    const stageAt = h => { const x1 = (h - tp) / w, p1 = x1 < 0 ? Math.exp(-x1 * x1) : Math.exp(-Math.pow(x1 / 2, 2)); const p2 = 0.35 * Math.exp(-Math.pow((h - tp - 24) / (w * 0.8), 2)); return base + (peakStage - base) * Math.min(1, p1 + p2); };
    const stage = Array.from({ length: N + 1 }, (_, k) => Math.round(stageAt(k * TICK / HOUR) * 100) / 100);
    return { ...add('gauge', i, 'station', `${places[i] ?? `Reach ${i + 1}`} river gauge`, { type: 'Point', coordinates: toLL(x, riverY(x)) }), x, base, danger, warn: danger - 1, stage };
  });
  const nearest = x => gauges.reduce((best, g) => Math.abs(g.x - x) < Math.abs(best.x - x) ? g : best, gauges[0]);

  const zoneNames = r.shuffle(ZONE_NAMES);
  const zones = Array.from({ length: p.zones }, (_, i) => {
    const x = r.range(-25000, 25000), y = riverY(x) + r.pick([-1, 1]) * r.range(500, 4000), g = nearest(x);
    return { ...add('zone', i, 'evacuation_zone', `${zoneNames[i] ?? `Village ${i + 1}`} village`, ring(toLL, x, y, 1200)), x, g, thr: g.base + r.range(3, 7), lag: r.range(3, 10) * HOUR };
  });
  const roadNames = r.shuffle(ROAD_NAMES);
  const roads = Array.from({ length: p.roads }, (_, i) => {
    const x = r.range(-25000, 25000), y = riverY(x) + r.pick([-1, 1]) * r.range(300, 3500), g = nearest(x);
    const pts = [[x - 1500, y + r.range(-600, 600)], [x, y], [x + 1500, y + r.range(-600, 600)]];
    return { ...add('road', i, 'road', roadNames[i] ?? `Road ${i + 1}`, { type: 'LineString', coordinates: pts.map(q => toLL(q[0], q[1])) }), g, thr: g.base + r.range(3.5, 7.5), delay: r.range(3, 12) * HOUR };
  });
  const shelterNames = r.shuffle(SHELTER_NAMES);
  const shelters = Array.from({ length: p.shelters }, (_, i) => ({
    ...add('shelter', i, 'shelter', shelterNames[i] ?? `Camp ${i + 1}`, { type: 'Point', coordinates: toLL(-20000 + (40000 * i) / Math.max(1, p.shelters - 1) + r.range(-1500, 1500), riverY(0) + r.pick([-1, 1]) * r.range(5000, 9000)) }),
    cap0: r.int(150, 500), share: r.range(0.6, 1.4), openDelay: r.range(60, 240) * MIN
  }));

  // precompute "last time the water was still this high" for slow reopening / lifting
  const lastAtLeast = (g, level) => { for (let k = N; k >= 0; k--) if (g.stage[k] >= level) return k * TICK; return -Infinity; };
  const sevOf = { none: 0, warning: 1, order: 2 };
  for (const z of zones) { z.maxSev = 0; z.liftAt = lastAtLeast(z.g, z.thr - 0.5) + z.lag; }
  for (const x of roads) { x.lastBlocked = lastAtLeast(x.g, x.thr); }
  const gaugeState = new Map(gauges.map(g => [g.key, { tier: 0, ever: false }]));
  const tiersOf = g => [g.warn - 1, g.warn, g.danger];
  const WARN = ['none', 'watch', 'warning', 'severe'];
  const ordersAt = []; let firstOrder = null;
  for (let i = 0; i <= N; i++) {
    const ms = i * TICK;
    for (const g of gauges) {
      const s = g.stage[i], st = gaugeState.get(g.key), th = tiersOf(g);
      const raw = s >= th[2] ? 3 : s >= th[1] ? 2 : s >= th[0] ? 1 : 0;
      if (raw > st.tier) st.tier = raw; else while (st.tier > 0 && s < th[st.tier - 1] - 0.3) st.tier--;
      if (st.tier > 0) st.ever = true;
      series.push(g.key, 'gauge_height', i, s);
      const slope = ((g.stage[Math.min(N, i + 12)] - g.stage[Math.max(0, i - 12)]) / 2);
      series.push(g.key, 'river_trend', i, slope > 0.04 ? 'rising' : slope < -0.04 ? 'falling' : 'steady');
      series.push(g.key, 'flood_warning_level', i, st.tier === 0 && st.ever ? 'cleared' : WARN[st.tier]);
    }
    let orders = 0;
    for (const z of zones) {
      const s = z.g.stage[i], now = s >= z.thr ? 'order' : s >= z.thr - 0.8 ? 'warning' : 'none';
      z.maxSev = Math.max(z.maxSev, sevOf[now]);
      const st = ms >= z.liftAt && z.maxSev > 0 ? 'lifted' : ['none', 'warning', 'order'][z.maxSev];
      if (st === 'order') orders++;
      series.push(z.key, 'evacuation_status', i, st);
    }
    for (const x of roads) {
      const s = x.g.stage[i];
      let st = s >= x.thr ? 'blocked' : s >= x.thr - 0.6 ? 'restricted' : 'open';
      if (st !== 'blocked' && ms > x.lastBlocked && ms < x.lastBlocked + x.delay) st = 'restricted';
      series.push(x.key, 'accessibility', i, st);
    }
    ordersAt.push(orders);
    if (firstOrder === null && orders > 0) firstOrder = ms;
  }
  simulateShelters(series, shelters, ordersAt, firstOrder, N, { ratePerZoneHour: 40 });

  return makeWorld({
    runKey, t0, N, entities, series, shelters: shelters.map(s => s.key),
    inventory: [...gauges.flatMap(g => [{ entity: g.key, variable: 'gauge_height' }, { entity: g.key, variable: 'river_trend' }, { entity: g.key, variable: 'flood_warning_level' }]),
      ...zones.map(z => ({ entity: z.key, variable: 'evacuation_status' })), ...roads.map(x => ({ entity: x.key, variable: 'accessibility' })),
      ...shelters.flatMap(s => [{ entity: s.key, variable: 'capacity_remaining' }, { entity: s.key, variable: 'operational_status' }])],
    headline: gauges.map(g => ({ entity: g.key, variable: 'gauge_height' })),
    statuses: [...gauges.map(g => ({ entity: g.key, variable: 'river_trend', med: 30, coverage: 1 })),
      ...gauges.map(g => ({ entity: g.key, variable: 'flood_warning_level', med: 20, coverage: 1 })),
      ...zones.map(z => ({ entity: z.key, variable: 'evacuation_status', med: 35, coverage: 1 })),
      ...roads.map(x => ({ entity: x.key, variable: 'accessibility', med: 40, coverage: 0.85 }))],
    profile: {
      hazard: 'flood', hazard_type: 'flood', region: 'India (fictional river district)', time_zone: 'Asia/Kolkata',
      incident: { name: 'Rangapani river flood', description: 'Simulated monsoon flood, India. Fictional river, villages and agencies.' },
      orgs: {
        official: ['sim-in-state-disaster-authority', 'State disaster management authority (simulated)'], facility: ['sim-in-relief-camps', 'Relief camp managers (simulated)'],
        sitrep: ['sim-in-water-commission', 'River and weather agencies, bulletin style (simulated)'], community: ['sim-in-community', 'Village reporters (simulated)'],
        media: ['sim-in-media-social', 'News and messaging-app posts (simulated)']
      },
      titles: { official: 'State disaster management feed', facility: 'Relief camp updates', sitrep_fields: 'Flood situation bulletin (gauge fields)',
        sitrep_narrative: 'Flood situation bulletin (text, extracted)', citizen: 'Village observations', news: 'News and messaging-app posts' },
      timing: { headlineEveryMin: 60, headlineLagMin: 20, reaffirmHours: 6, sitrep: { form: 'Flood situation bulletin (simulated)', intervalH: 6, firstH: [3, 6], lagH: [1, 3] } },
      projection: () => 'Water levels are expected to stay high at downstream gauges; low-lying roads may remain impassable and camps remain open.'
    }
  });
}
