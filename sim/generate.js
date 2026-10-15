// Usage: node sim/generate.js --hazard wildfire|tsunami|flood --preset rich|sparse_structured|sparse_unstructured|degraded
//          [--seed 42] [--end-at ISO] [--tag name] [--set key=value ...] [--dry-run]
// Environment: reads .env for the local owner credentials; SIM_DB selects another database (e.g. a disposable one).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import * as wildfire from './hazards/wildfire.js';
import * as tsunami from './hazards/tsunami.js';
import * as flood from './hazards/flood.js';
import { generateReports, SOURCE_DEFS } from './sources.js';
import { loadRun } from './load.js';

export const HAZARDS = { wildfire, tsunami, flood };
export const PRESETS = ['rich', 'sparse_structured', 'sparse_unstructured', 'degraded'];

export async function preset(name) {
  if (!PRESETS.includes(name)) throw new Error(`Unknown preset ${name}. Choose: ${PRESETS.join(', ')}`);
  return JSON.parse(await readFile(new URL(`./presets/${name}.json`, import.meta.url), 'utf8'));
}

// Pure and deterministic: same hazard, preset, seed and end time always yield the same world and reports.
export async function buildRun({ hazard, presetName, seed = 42, endMs, overrides = {}, tag = '' }) {
  const module = HAZARDS[hazard];
  if (!module) throw new Error(`Unknown hazard ${hazard}. Choose: ${Object.keys(HAZARDS).join(', ')}`);
  const params = { ...module.defaults, ...(await preset(presetName)), ...overrides };
  const runKey = `sim-${hazard}-${presetName.replaceAll('_', '-')}-s${seed}${tag ? `-${tag}` : ''}`;
  const w = module.build(params, seed, endMs, runKey);
  const reports = generateReports(w, params, seed);
  return { w, reports, params, runKey };
}

export function summarize({ w, reports }) {
  const bySource = Object.fromEntries(Object.keys(SOURCE_DEFS).map(s => [s, reports.filter(r => r.source === s).length]));
  const structured = new Set(['official', 'facility', 'sitrep_fields']);
  const seen = new Set(), seenStructured = new Set();
  for (const r of reports) for (const c of r.claims) { const k = `${c.entity}|${c.variable}`; seen.add(k); if (structured.has(r.source)) seenStructured.add(k); }
  const inv = w.inventory.map(i => `${i.entity}|${i.variable}`);
  return {
    region: w.profile.region, entities: w.entities.length, inventory_items: inv.length, reports: reports.length,
    claims: reports.reduce((n, r) => n + r.claims.length, 0), by_source: bySource,
    inventory_with_any_claim: `${inv.filter(k => seen.has(k)).length}/${inv.length}`,
    inventory_with_structured_claim: `${inv.filter(k => seenStructured.has(k)).length}/${inv.length}`,
    truth_segments: [...w.segments.values()].reduce((n, s) => n + s.length, 0)
  };
}

async function envFile() {
  try {
    return Object.fromEntries((await readFile('.env', 'utf8')).split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^['"]|['"]$/g, '')]; }));
  } catch { return {}; }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), get = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const overrides = {};
  args.forEach((a, i) => { if (a === '--set') { const [k, v] = args[i + 1].split('='); overrides[k] = Number(v); } });
  const hazard = get('hazard'), presetName = get('preset', 'rich'), seed = Number(get('seed', 42)), tag = get('tag', '');
  const endMs = Date.parse(get('end-at', new Date().toISOString().slice(0, 16) + ':00Z'));
  if (!hazard || !Number.isFinite(endMs)) { console.error('Usage: node sim/generate.js --hazard wildfire|tsunami|flood [--preset rich] [--seed 42] [--end-at ISO] [--tag x] [--dry-run]'); process.exit(2); }
  const run = await buildRun({ hazard, presetName, seed, endMs, overrides, tag });
  console.log(`${run.runKey}  (${run.w.profile.region})`);
  console.log(JSON.stringify(summarize(run), null, 2));
  if (!args.includes('--dry-run')) {
    const env = await envFile();
    const client = new pg.Client({ host: '127.0.0.1', port: Number(env.FT_DB_PORT ?? 55432), database: process.env.SIM_DB ?? env.FT_DB_NAME ?? 'fftrust', user: env.FT_DB_OWNER ?? 'ft_owner', password: env.FT_DB_PASSWORD });
    await client.connect();
    try {
      const result = await loadRun(client, { ...run, scenario: presetName, preset: presetName, seed });
      console.log('loaded:', JSON.stringify(result));
    } finally { await client.end(); }
  }
}
