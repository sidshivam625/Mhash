// routeShelfLife: for a trip to a shelter, show how old the newest evidence is on EACH road it relies on, and
// name the weakest link. It reports evidence age. It never says a route is safe, and it says how much of the
// route our tracked roads do not cover at all.
//
// Where the road list comes from (ROUTES_PROVIDER):
//   plans  - a stored plan in workspace.route_plans, else a corridor derived from our own road geometry
//            (roads within a buffer of the straight line zone -> shelter, in travel order). Approximate, labelled so.
//   google - the Google Routes API gives a real drive route; its polyline is matched to the roads we track.
//            The route itself is not stored.
import { fmtWhen, agoText } from './time.js';

const BLOCKED = /(block|clos|imped|impass|cut|flood|damag|inaccess|unpass)/i, RESTRICTED = /(restrict|limit|emergency|one lane|reduced)/i, OPEN = /(^open|passable|clear)/i;
export const roadStatus = value => {
  const v = String(value ?? '');
  return BLOCKED.test(v) ? 'closed' : RESTRICTED.test(v) ? 'restricted' : OPEN.test(v) ? 'open' : 'other';
};

// --- Google polyline (precision 5) ------------------------------------------------------------------
export function decodePolyline(encoded) {
  const pts = []; let i = 0, lat = 0, lng = 0;
  const next = () => { let r = 0, shift = 0, b; do { if (i >= encoded.length) throw new Error('Bad polyline.'); b = encoded.charCodeAt(i++) - 63; r |= (b & 31) << shift; shift += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < encoded.length) { lat += next(); lng += next(); pts.push([lng / 1e5, lat / 1e5]); }
  return pts;
}

export async function googleRoute({ apiKey, from, to, fetchImpl = fetch, timeoutMs = 8000 }) {
  if (!apiKey) throw Object.assign(new Error('GOOGLE_MAPS_API_KEY is not set.'), { status: 503 });
  const point = p => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const res = await fetchImpl('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration' },
    body: JSON.stringify({ origin: point(from), destination: point(to), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' })
  });
  if (!res.ok) throw Object.assign(new Error('The routing service could not plan this trip.'), { status: 503 });
  const route = (await res.json()).routes?.[0];
  if (!route?.polyline?.encodedPolyline) throw Object.assign(new Error('The routing service found no drivable route.'), { status: 404 });
  return { points: decodePolyline(route.polyline.encodedPolyline), distance_m: route.distanceMeters ?? null };
}

// --- road lists from the database -------------------------------------------------------------------
const roadSql = (lineExpr, bufferParam) => `
  SELECT e.entity_key, e.name, ST_LineLocatePoint(line.g, ST_ClosestPoint(line.g, e.geom)) AS t,
         ST_Distance(e.geom::geography, line.g::geography) AS distance_m
  FROM core.entities e JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$1, ${lineExpr} line
  WHERE e.entity_type='road' AND e.geom IS NOT NULL AND ST_DWithin(e.geom::geography, line.g::geography, ${bufferParam})
  ORDER BY distance_m LIMIT 8`;

export async function placePair(c, incidentId, fromKey, toKey) {
  const rows = (await c.query(`SELECT e.entity_key, e.name, e.entity_type, ST_AsGeoJSON(ST_PointOnSurface(e.geom))::json AS point, e.entity_id
    FROM core.entities e JOIN core.entity_incidents ei USING(entity_id) WHERE ei.incident_id=$1 AND e.entity_key = ANY($2::text[]) AND e.geom IS NOT NULL`, [incidentId, [fromKey, toKey]])).rows;
  const from = rows.find(r => r.entity_key === fromKey), to = rows.find(r => r.entity_key === toKey);
  return from && to && from.entity_key !== to.entity_key ? { from, to } : null;
}

export async function storedPlan(c, incidentId, fromId, toId) {
  const plan = (await c.query('SELECT plan_id, method, length_m FROM workspace.route_plans WHERE incident_id=$1 AND from_entity_id=$2 AND to_entity_id=$3', [incidentId, fromId, toId])).rows[0];
  if (!plan) return null;
  const roads = (await c.query(`SELECT e.entity_key, e.name FROM workspace.route_segments s JOIN core.entities e USING(entity_id) WHERE s.plan_id=$1 ORDER BY s.seq`, [plan.plan_id])).rows;
  return { method: plan.method, length_m: plan.length_m, roads };
}

export async function corridor(c, incidentId, fromKey, toKey, bufferM = 2500) {
  const line = `(SELECT ST_MakeLine(ST_PointOnSurface(a.geom), ST_PointOnSurface(b.geom)) AS g FROM core.entities a, core.entities b WHERE a.entity_key=$2 AND b.entity_key=$3)`;
  const roads = (await c.query(roadSql(line, '$4'), [incidentId, fromKey, toKey, bufferM])).rows;
  const length = (await c.query(`SELECT ST_Length(ST_MakeLine(ST_PointOnSurface(a.geom), ST_PointOnSurface(b.geom))::geography)::int AS m FROM core.entities a, core.entities b WHERE a.entity_key=$1 AND b.entity_key=$2`, [fromKey, toKey])).rows[0];
  return { method: 'corridor', length_m: length?.m ?? null, roads: roads.sort((x, y) => x.t - y.t) };
}

// Match a real route to the roads we track, and measure how much of it they cover.
export async function matchPolyline(c, incidentId, points, matchMeters) {
  const wkt = `LINESTRING(${points.map(p => `${p[0]} ${p[1]}`).join(',')})`;
  const line = `(SELECT ST_SetSRID(ST_GeomFromText($2),4326) AS g)`;
  const roads = (await c.query(roadSql(line, '$3').replace('ORDER BY distance_m LIMIT 8', 'ORDER BY t LIMIT 40'), [incidentId, wkt, matchMeters])).rows;
  const cover = (await c.query(`WITH l AS (SELECT ST_SetSRID(ST_GeomFromText($2),4326) AS g)
    SELECT ST_Length(l.g::geography) AS total_m,
      coalesce(ST_Length(ST_Intersection(l.g, (SELECT ST_Union(ST_Buffer(e.geom::geography, $3)::geometry) FROM core.entities e
        JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$1
        WHERE e.entity_type='road' AND e.geom IS NOT NULL AND ST_DWithin(e.geom::geography, l.g::geography, $3)))::geography), 0) AS covered_m FROM l`,
    [incidentId, wkt, matchMeters])).rows[0];
  return { method: 'google', length_m: Math.round(cover.total_m), covered_fraction: cover.total_m > 0 ? Math.min(1, cover.covered_m / cover.total_m) : 0, roads };
}

// --- the evidence along a route (pure) ----------------------------------------------------------------
export function evaluateRoute({ route, items, tz, nowMs }) {
  const segments = route.roads.map(r => {
    const mine = items.filter(i => i.entity_key === r.entity_key);
    const access = mine.find(i => i.variable_key === 'accessibility') ?? mine.find(i => ['fresh', 'stale'].includes(i.state)) ?? mine[0] ?? null;
    const hasEvidence = access && ['fresh', 'stale', 'no_rule'].includes(access.state);
    const status = !hasEvidence ? 'no_report' : roadStatus(access.value);
    return {
      entity_key: r.entity_key, name: r.name, status,
      value: hasEvidence ? access.value : null, variable_name: access?.variable_name ?? null,
      freshness: access?.state ?? 'no_report', observed_end: hasEvidence ? access.observed_end : null,
      age_seconds: hasEvidence ? access.age_seconds : null, stale_at: access?.stale_at ?? null, limit_seconds: access?.limit_seconds ?? null,
      source: access?.source ?? null, conflict: !!access?.conflict, claim_id: hasEvidence ? access.claim_id : null
    };
  });
  const withEvidence = segments.filter(s => s.age_seconds !== null);
  const weakest = withEvidence.length ? withEvidence.reduce((a, b) => (b.age_seconds > a.age_seconds ? b : a)) : null;
  const closed = segments.filter(s => s.status === 'closed'), restricted = segments.filter(s => s.status === 'restricted');
  const missing = segments.filter(s => s.status === 'no_report'), stale = segments.filter(s => s.freshness === 'stale');
  const lines = [];
  for (const s of closed) lines.push(`${s.name} is reported ${s.value} (${fmtWhen(Date.parse(s.observed_end), tz, nowMs)}${s.freshness === 'stale' ? `, ${agoText(s.age_seconds)} ago, may have changed` : ''}).`);
  for (const s of restricted) lines.push(`${s.name} is reported ${s.value} (${fmtWhen(Date.parse(s.observed_end), tz, nowMs)}).`);
  if (weakest) lines.push(`This route relies on a road report ${agoText(weakest.age_seconds)} old (${weakest.name}, ${fmtWhen(Date.parse(weakest.observed_end), tz, nowMs)}).`);
  if (missing.length) lines.push(`No report at all for ${missing.map(s => s.name).join(', ')}.`);
  if (!segments.length) lines.push('We track no roads along this trip, so there is no road evidence for it.');
  if (route.covered_fraction !== undefined && route.covered_fraction < 0.95) lines.push(`Only ${Math.round(route.covered_fraction * 100)}% of this route runs along roads we track.`);
  else if (route.method === 'corridor') lines.push('The roads listed are those near the straight line between the two places, not a turn-by-turn route.');
  return {
    method: route.method, length_m: route.length_m ?? null, covered_fraction: route.covered_fraction ?? null,
    segments, weakest: weakest ? { entity_key: weakest.entity_key, name: weakest.name, age_seconds: weakest.age_seconds, observed_end: weakest.observed_end } : null,
    summary: { closed: closed.length, restricted: restricted.length, stale: stale.length, no_report: missing.length, total: segments.length },
    lines,
    note: 'This shows how old the evidence is on each road. It is not a safety assessment.'
  };
}
