import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHosts, contentSecurityPolicy } from '../csp.js';
import { loadConfig } from '../config.js';

test('the policy is strict by default and names every external host explicitly', () => {
  const plain = contentSecurityPolicy();
  assert.match(plain, /script-src 'self'(;|$)/); assert.match(plain, /object-src 'none'/); assert.match(plain, /frame-ancestors 'none'/);
  assert.ok(!/https:/.test(plain), 'no external host unless configured');
  const csp = contentSecurityPolicy({ sockets: 'wss://app.example.org', mapHosts: ['https://tiles.example.com', 'https://*.topo.example.net'] });
  assert.match(csp, /img-src 'self' data: blob: https:\/\/tiles\.example\.com https:\/\/\*\.topo\.example\.net;/);
  assert.match(csp, /connect-src 'self' wss:\/\/app\.example\.org https:\/\/tiles\.example\.com https:\/\/\*\.topo\.example\.net;/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.ok(!/unsafe-inline|unsafe-eval|script-src[^;]*https:/.test(csp), 'scripts and styles never get external hosts');
});

test('map hosts must be plain https hosts: nothing else can be smuggled into the policy through the environment', () => {
  assert.deepEqual(checkHosts(['https://a.tile.example.com', 'https://*.example.org:8443']), ['https://a.tile.example.com', 'https://*.example.org:8443']);
  for (const bad of ["https://x.com; script-src *", 'http://tiles.example.com', '*', "https://x.com 'unsafe-inline'", 'https://localhost', 'data:']) assert.throws(() => checkHosts([bad]), /WEB_MAP_HOSTS/, bad);
});

test('the configured defaults cover the basemaps the frontend uses, and can be replaced from the environment', () => {
  assert.deepEqual(loadConfig({}).web.mapHosts, ['https://server.arcgisonline.com', 'https://*.tile.opentopomap.org']);
  assert.deepEqual(loadConfig({ WEB_MAP_HOSTS: 'https://tiles.example.com' }).web.mapHosts, ['https://tiles.example.com']);
  assert.deepEqual(loadConfig({ WEB_MAP_HOSTS: 'none' }).web.mapHosts, []);
  assert.throws(() => loadConfig({ WEB_MAP_HOSTS: 'http://insecure.example.com' }), /WEB_MAP_HOSTS/);
});
