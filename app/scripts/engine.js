// The engine: turns the evidence picture into verification tasks and keeps them moving. It never changes evidence.
//
//   npm run engine -- --incident sim-flood-rich-s42
//   npm run engine -- --all [--watch 30]        (repeat every 30 seconds; stop with Ctrl+C)
//
// Connects with the database OWNER credential from .env (like the simulator and route planner) and then switches to the
// narrow ft_analyst / ft_engine roles for every query, so it can do no more than those roles are granted.
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { runTasks } from '../engine/run.js';

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);

const fromFile = await readFile('.env', 'utf8').catch(() => '');
const env = {
  ...Object.fromEntries(fromFile.split(/\r?\n/).filter(l => l && !l.startsWith('#') && l.includes('=')).map(l => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1).replace(/^['"]|['"]$/g, '')];
  })),
  ...process.env
};

if (!flag('all') && !option('incident')) { console.error('Usage: npm run engine -- --incident <incident_key> | --all  [--watch <seconds>]'); process.exit(2); }
const watch = option('watch') === undefined ? 0 : Number(option('watch'));
if (!Number.isFinite(watch) || watch < 0 || (watch > 0 && watch < 5)) { console.error('--watch must be at least 5 seconds.'); process.exit(2); }

const client = new pg.Client({
  host: '127.0.0.1', port: Number(env.FT_DB_PORT ?? 55432), database: process.env.SIM_DB ?? env.FT_DB_NAME ?? 'fftrust',
  user: env.FT_DB_OWNER ?? 'ft_owner', password: env.FT_DB_PASSWORD
});
await client.connect();

async function once() {
  const incidents = flag('all')
    ? (await client.query(`SELECT incident_key FROM core.incidents WHERE data_mode <> 'archive' ORDER BY incident_key`)).rows.map(r => r.incident_key)
    : [option('incident')];
  for (const key of incidents) {
    try {
      const s = await runTasks(client, key);
      console.log(`${new Date().toISOString()}  ${key}: ${s.created} new, ${s.refreshed} re-ranked, ${s.advanced} moved on, ${s.resolved} resolved, ${s.cancelled} cancelled, ${s.open} open${s.skipped.length ? `, skipped: ${s.skipped.join('; ')}` : ''}`);
    } catch (error) {
      console.error(`${key}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

try {
  await once();
  while (watch > 0) { await new Promise(resolve => setTimeout(resolve, watch * 1000)); await once(); }
} finally {
  await client.end();
}
