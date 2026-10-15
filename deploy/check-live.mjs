// Read-only smoke check. No credentials or state-changing requests are sent.
// node deploy/check-live.mjs --frontend https://site.example --backend https://service.region.run.app
const args = process.argv.slice(2);
const option = name => args[args.indexOf(`--${name}`) + 1];
const required = name => {
  const value = option(name);
  if (!args.includes(`--${name}`) || !value || value.startsWith('--')) throw new Error(`Supply --${name} https://host`);
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`--${name} must be a bare HTTPS origin`);
  }
  return url.origin;
};

const frontend = required('frontend'), backend = required('backend');
async function get(base, path) {
  const response = await fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (response.status !== 200) throw new Error(`${base}${path}: expected 200, got ${response.status}`);
  return response;
}
const page = await get(frontend, '/');
const viaProxy = await get(frontend, '/api/features');
const direct = await get(backend, '/api/features');
for (const [name, response] of [['frontend', page], ['proxied API', viaProxy], ['backend API', direct]]) {
  for (const header of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) {
    if (!response.headers.get(header)) throw new Error(`${name}: missing ${header}`);
  }
}
if (!page.headers.get('strict-transport-security')) throw new Error('frontend: missing HSTS');
for (const [name, response] of [['proxied API', viaProxy], ['backend API', direct]]) {
  if (!/no-store/.test(response.headers.get('cache-control') ?? '')) throw new Error(`${name}: API response can be cached`);
  if (!/application\/json/.test(response.headers.get('content-type') ?? '')) throw new Error(`${name}: expected JSON`);
}
const proxyFeatures = await viaProxy.json(), directFeatures = await direct.json();
if (JSON.stringify(proxyFeatures) !== JSON.stringify(directFeatures)) throw new Error('Vercel API proxy and Cloud Run returned different feature settings');
console.log('Live read-only checks passed: frontend HTTPS headers, API proxy, no-store, and backend response.');
