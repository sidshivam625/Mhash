// Materialises route plans (zone -> shelter) for an incident from the registered road geometry, so each plan can be
// inspected, edited or replaced by a curated one. The public route feature works without this (it derives the same
// corridor on demand); stored plans win when present.
//
//   npm run routes:plan -- --incident sim-flood-rich-s42 [--buffer 2500] [--replace]
//   npm run routes:plan -- --all
//
// Uses the database OWNER credential from .env, like the simulator: plans are reference data, not app traffic.
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { corridor } from '../features/routes.js';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);

const env = Object.fromEntries((await readFile('.env', 'utf8')).split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => {
  const i = l.indexOf('=');
  return [l.slice(0, i), l.slice(i + 1).replace(/^['"]|['"]$/g, '')];
}));
const client = new pg.Client({
  host: '127.0.0.1', port: Number(env.FT_DB_PORT ?? 55432), database: process.env.SIM_DB ?? env.FT_DB_NAME ?? 'fftrust',
  user: env.FT_DB_OWNER ?? 'ft_owner', password: env.FT_DB_PASSWORD
});

const bufferMeters = Number(option('buffer', 2500));
if (!Number.isFinite(bufferMeters) || bufferMeters < 100 || bufferMeters > 20000) throw new Error('--buffer must be between 100 and 20000 metres.');
if (!flag('all') && !option('incident')) { console.error('Usage: npm run routes:plan -- --incident <incident_key> [--buffer 2500] [--replace]   or   --all'); process.exit(2); }

await client.connect();
try {
  const incidents = (await client.query(
    `SELECT incident_id, incident_key FROM core.incidents WHERE ($1::boolean OR incident_key = $2) AND data_mode <> 'archive' ORDER BY incident_key`,
    [flag('all'), option('incident', '')])).rows;
  if (!incidents.length) throw new Error('No matching incident.');

  for (const incident of incidents) {
    const places = type => client.query(
      `SELECT e.entity_id, e.entity_key FROM core.entities e JOIN core.entity_incidents ei USING (entity_id)
       WHERE ei.incident_id = $1 AND e.entity_type = $2 AND e.geom IS NOT NULL ORDER BY e.entity_key`, [incident.incident_id, type]).then(r => r.rows);
    const [zones, shelters] = [await places('evacuation_zone'), await places('shelter')];
    await client.query('BEGIN');
    if (flag('replace')) await client.query('DELETE FROM workspace.route_plans WHERE incident_id = $1', [incident.incident_id]);
    let created = 0, skipped = 0;
    for (const zone of zones) {
      for (const shelter of shelters) {
        const plan = await corridor(client, incident.incident_id, zone.entity_key, shelter.entity_key, bufferMeters);
        const inserted = await client.query(
          `INSERT INTO workspace.route_plans (incident_id, from_entity_id, to_entity_id, method, length_m)
           VALUES ($1, $2, $3, 'corridor', $4) ON CONFLICT (incident_id, from_entity_id, to_entity_id) DO NOTHING RETURNING plan_id`,
          [incident.incident_id, zone.entity_id, shelter.entity_id, plan.length_m]);
        if (!inserted.rowCount) { skipped++; continue; }
        for (const [index, road] of plan.roads.entries()) {
          await client.query(
            `INSERT INTO workspace.route_segments (plan_id, seq, entity_id) SELECT $1, $2, entity_id FROM core.entities WHERE entity_key = $3`,
            [inserted.rows[0].plan_id, index + 1, road.entity_key]);
        }
        created++;
      }
    }
    await client.query('COMMIT');
    console.log(`${incident.incident_key}: ${created} plans created, ${skipped} already existed (${zones.length} zones x ${shelters.length} shelters, buffer ${bufferMeters} m)`);
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}
