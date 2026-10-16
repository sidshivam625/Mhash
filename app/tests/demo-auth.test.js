import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { canSee } from '../service.js';

const start = async (t, options) => {
  const webRoot = await mkdtemp(path.join(tmpdir(), 'ff-demo-'));
  await writeFile(path.join(webRoot, 'index.html'), '<!doctype html><title>SIGNAL</title>');
  t.after(() => rm(webRoot, { recursive: true, force: true }));
  const workspace = { bootstrap: async user => ({ incidents: user?.incidents ?? [] }) };
  const app = createApp({ workspace, webRoot, ...options });
  app.listen(0, '127.0.0.1'); await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const base = `http://127.0.0.1:${app.address().port}`;
  return (url, body, headers = {}) => fetch(base + url, { method: body === undefined ? 'GET' : 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
};

test('demo mode signs in by role without a key, and only for staff roles', async t => {
  const request = await start(t, { authMode: 'demo' });
  assert.equal((await request('/api/session', { role: 'admin' })).status, 400);
  assert.equal((await request('/api/session', { token: 'anything-at-all-that-is-long-enough' })).status, 400);
  const login = await request('/api/session', { role: 'analyst' });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const session = await (await request('/api/session', undefined, { Cookie: cookie })).json();
  assert.equal(session.auth_mode, 'demo');
  assert.equal(session.user.role, 'analyst');
  assert.deepEqual(session.user.incidents, ['*']);
  assert.equal((await (await request('/api/bootstrap', undefined, { Cookie: cookie })).json()).auth_mode, 'demo');
  await request('/api/logout', {}, { Cookie: cookie });
  assert.equal((await (await request('/api/session', undefined, { Cookie: cookie })).json()).user, null);
});

test('with no sign-in configured (the default) role sign-in is refused', async t => {
  const request = await start(t, {});
  assert.equal((await request('/api/session', { role: 'analyst' })).status, 400);
  assert.equal((await (await request('/api/session')).json()).auth_mode, 'none');
});

test('the wildcard incident opens every incident, a named list opens only its own', () => {
  assert.equal(canSee({ incidents: ['*'] }, 'any-incident'), true);
  assert.equal(canSee({ incidents: ['a'] }, 'a'), true);
  assert.equal(canSee({ incidents: ['a'] }, 'b'), false);
  assert.equal(canSee(null, 'a'), false);
});
