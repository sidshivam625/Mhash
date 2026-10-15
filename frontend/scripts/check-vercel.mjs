// Runs before every Vercel build (the "vercel-build" script). It refuses to build while vercel.json still points at the
// placeholder backend, because the site would deploy fine and then fail on every request.
import { readFileSync } from 'node:fs';

const raw = readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
let config;
try { config = JSON.parse(raw); } catch (error) { fail(`vercel.json is not valid JSON: ${error.message}`); }

if (raw.includes('REPLACE_WITH')) fail('vercel.json still contains REPLACE_WITH_BACKEND_HOST. Put your Cloud Run host there (for example feelfree-abc123-el.a.run.app, no https://), commit, and deploy again.');

const api = config.rewrites?.find(r => r.source.startsWith('/api/'));
if (!api || !/^https:\/\/[a-z0-9.-]+\/api\/:path\*$/.test(api.destination)) fail('The /api rewrite must be https://<backend host>/api/:path*.');
if (config.rewrites.indexOf(api) > config.rewrites.findIndex(r => r.destination === '/index.html')) fail('The /api rewrite must come before the catch-all, or every API call would return the web page.');

console.log(`vercel.json ok: /api is proxied to ${new URL(api.destination).host}`);

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}
