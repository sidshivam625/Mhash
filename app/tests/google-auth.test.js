import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { authFromEnv, parseUsers } from '../auth.js';
import { fakeGoogle, signInAs, CLIENT_ID } from './fake-google.js';

const USERS = [
  { email: 'Analyst@Example.com', role: 'analyst' },
  { email: 'field@example.com', role: 'responder', incidents: ['demo-flood-01'] }
];

async function start(t, { authOptions = { users: parseUsers(JSON.stringify(USERS)) }, mode = 'google' } = {}) {
  const webRoot = await mkdtemp(path.join(tmpdir(), 'ff-google-'));
  await writeFile(path.join(webRoot, 'index.html'), '<!doctype html><title>SIGNAL</title>');
  t.after(() => rm(webRoot, { recursive: true, force: true }));
  const fake = fakeGoogle(authOptions);
  const workspace = { bootstrap: async user => ({ role: user?.role ?? 'public', incidents: user?.incidents ?? [] }) };
  const app = createApp({ workspace, webRoot, authMode: mode, google: mode === 'google' ? fake.google : null, rates: { login: 1000 } });
  app.listen(0, '127.0.0.1'); await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const request = (url, body, headers = {}) => fetch(base + url, { method: body === undefined ? 'GET' : 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { base, fake, request };
}

test('a listed Google account signs in with the role the server gives it, and only then', async t => {
  const { base, fake, request } = await start(t);
  const session = await (await request('/api/session')).json();
  assert.equal(session.auth_mode, 'google');
  assert.equal(session.user, null);

  const run = await signInAs(base, fake, { email: 'analyst@example.com', name: 'Asha Analyst' });
  assert.equal(run.location, '/');
  assert(run.cookie, 'a session cookie is issued');
  const me = await (await request('/api/session', undefined, { Cookie: run.cookie })).json();
  assert.equal(me.user.role, 'analyst');                                  // matched case-insensitively
  assert.equal(me.user.name, 'Asha Analyst');
  assert.deepEqual(me.user.incidents, ['*']);
  assert.equal((await (await request('/api/bootstrap', undefined, { Cookie: run.cookie })).json()).role, 'analyst');

  const field = await signInAs(base, fake, { email: 'field@example.com', name: 'Field Fatima' });
  assert.deepEqual((await (await request('/api/session', undefined, { Cookie: field.cookie })).json()).user.incidents, ['demo-flood-01']);

  await request('/api/logout', {}, { Cookie: run.cookie });
  assert.equal((await (await request('/api/session', undefined, { Cookie: run.cookie })).json()).user, null);
});

test('the authorization request carries PKCE, a nonce, and the right redirect address', async t => {
  const { base, fake } = await start(t);
  const run = await signInAs(base, fake, { email: 'analyst@example.com' });
  const q = run.authorize.searchParams;
  assert.equal(run.authorize.origin + run.authorize.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(q.get('client_id'), CLIENT_ID);
  assert.equal(q.get('redirect_uri'), `${base}/api/auth/google/callback`);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert(q.get('code_challenge') && q.get('nonce') && q.get('state'));
  assert.equal(q.get('scope'), 'openid email profile');
  const exchange = fake.calls.at(-1).form;
  assert.equal(exchange.get('client_secret'), 'test-secret');              // the secret only ever goes server to Google
  assert(exchange.get('code_verifier'));
  assert.match(run.start.headers.get('set-cookie'), /ff_oauth=.*HttpOnly; SameSite=Lax; Path=\/api\/auth\/google/);
});

test('refusals: unlisted account, unverified e-mail, forged state, missing cookie, replay, Google error', async t => {
  const { base, fake, request } = await start(t);
  const refused = async (identity, options, reason) => {
    const run = await signInAs(base, fake, identity, options);
    assert.equal(run.cookie, undefined);
    assert.equal(run.location, `/?sign_in=${reason}`);
  };
  await refused({ email: 'stranger@example.com' }, {}, 'denied');
  await refused({ email: 'analyst@example.com', email_verified: false }, {}, 'unverified');
  await refused({ email: 'analyst@example.com' }, { tamperState: true }, 'expired');
  await refused({ email: 'analyst@example.com' }, { dropCookie: true }, 'expired');
  await refused({ email: 'analyst@example.com', aud: 'someone-elses-app' }, {}, 'failed');
  await refused({ email: 'analyst@example.com', iss: 'https://evil.example' }, {}, 'failed');
  await refused({ email: 'analyst@example.com', exp: 1 }, {}, 'failed');
  await refused({ email: 'analyst@example.com', nonce: 'replayed-from-another-attempt' }, {}, 'failed');

  // an attempt can be used once
  const first = await fetch(`${base}/api/auth/google/start`, { redirect: 'manual' });
  const state = new URL(first.headers.get('location')).searchParams.get('state');
  const cookie = first.headers.get('set-cookie').split(';')[0];
  fake.nonce = new URL(first.headers.get('location')).searchParams.get('nonce'); fake.next = { email: 'analyst@example.com' };
  const used = await fetch(`${base}/api/auth/google/callback?code=c&state=${state}`, { redirect: 'manual', headers: { Cookie: cookie } });
  assert.equal(used.headers.get('location'), '/');
  const again = await fetch(`${base}/api/auth/google/callback?code=c&state=${state}`, { redirect: 'manual', headers: { Cookie: cookie } });
  assert.equal(again.headers.get('location'), '/?sign_in=expired');

  // the person pressed Cancel at Google
  const cancelled = await fetch(`${base}/api/auth/google/callback?error=access_denied`, { redirect: 'manual' });
  assert.equal(cancelled.headers.get('location'), '/?sign_in=cancelled');

  // a role cannot be self-assigned: the demo endpoint does nothing in Google mode
  assert.equal((await request('/api/session', { role: 'analyst' })).status, 400);
});

test('a default role applies to every verified account, narrowed by domain when set', async t => {
  const { base, fake, request } = await start(t, { authOptions: { users: [], defaultRole: 'responder', allowedDomains: ['uni.example'] } });
  const inside = await signInAs(base, fake, { email: 'student@uni.example', name: 'Sam' });
  assert.equal((await (await request('/api/session', undefined, { Cookie: inside.cookie })).json()).user.role, 'responder');
  const outside = await signInAs(base, fake, { email: 'someone@gmail.com' });
  assert.equal(outside.location, '/?sign_in=denied');
});

test('with no sign-in configured the staff screens stay closed and the start address says so', async t => {
  const { base, request } = await start(t, { mode: 'none' });
  assert.equal((await (await request('/api/session')).json()).auth_mode, 'none');
  assert.equal((await request('/api/session', { role: 'analyst' })).status, 400);
  const go = await fetch(`${base}/api/auth/google/start`, { redirect: 'manual' });
  assert.equal(go.headers.get('location'), '/?sign_in=off');
});

test('the environment picks the sign-in, and demo roles cannot be left on by accident on an HTTPS deployment', () => {
  assert.equal(authFromEnv({}).mode, 'none');
  assert.equal(authFromEnv({ AUTH_MODE: 'demo' }).mode, 'demo');
  assert.throws(() => authFromEnv({ AUTH_MODE: 'demo', APP_SECURE_COOKIES: 'true' }), /Refusing to start/);
  assert.equal(authFromEnv({ AUTH_MODE: 'demo', APP_SECURE_COOKIES: 'true', ALLOW_DEMO_ON_PUBLIC: 'true' }).mode, 'demo');
  const google = authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', AUTH_USERS: JSON.stringify(USERS) });
  assert.equal(google.mode, 'google'); assert.deepEqual(google.notes, []);
  assert.match(authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }).notes[0], /no one can sign in yet/);
  assert.throws(() => authFromEnv({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', AUTH_DEFAULT_ROLE: 'admin' }), /analyst or responder/);
  assert.throws(() => parseUsers('[{"email":"a@b.co","role":"admin"}]'), /analyst" or "responder/);
  assert.throws(() => parseUsers('not json'), /must be JSON/);
  assert.throws(() => parseUsers('[{"email":"nope","role":"analyst"}]'), /e-mail/);
});
