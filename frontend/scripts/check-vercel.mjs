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
const backend = new URL(api.destination.replace('/api/:path*', ''));
if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/.test(backend.hostname)) fail('The API proxy must point to the intended Cloud Run HTTPS host.');

const headersFor = source => Object.fromEntries((config.headers?.find(rule => rule.source === source)?.headers ?? []).map(h => [h.key.toLowerCase(), h.value]));
const pageHeaders = headersFor('/(.*)'), apiHeaders = headersFor('/api/:path*');
const csp = pageHeaders['content-security-policy'] ?? '';
if (!csp.includes("default-src 'self'") || !csp.includes("script-src 'self'") || !csp.includes("object-src 'none'") || !csp.includes("frame-ancestors 'none'")) fail('The page needs its restrictive Content-Security-Policy.');
if (csp.includes("'unsafe-inline'") || csp.includes("'unsafe-eval'")) fail('Unsafe inline scripts or evaluation must not be enabled in CSP.');
if (!csp.includes(`wss://${backend.host}`)) fail('The CSP WebSocket host must match the API backend.');
if (!/no-store/.test(apiHeaders['cache-control'] ?? '')) fail('Proxied API responses must have a no-store cache policy.');
if (apiHeaders['x-vercel-enable-rewrite-caching'] !== '0') fail('Vercel rewrite caching must be disabled for API responses.');
for (const key of ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'x-frame-options']) {
  if (!pageHeaders[key]) fail(`Missing ${key} page header.`);
}

const voiceHost = process.env.VITE_VOICE_HOST;
if (voiceHost && voiceHost !== backend.host) fail('VITE_VOICE_HOST must be the backend hostname without a scheme or path.');
for (const name of Object.keys(process.env)) {
  if (/^VITE_.*(SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY)/i.test(name)) fail(`${name} would be embedded in the public bundle. Keep secrets server-side.`);
}

console.log(`vercel.json ok: /api is proxied to ${backend.host}; security headers and public build variables checked`);

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}
