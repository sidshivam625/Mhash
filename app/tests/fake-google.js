// A stand-in for Google's token endpoint, so the whole sign-in can be exercised without credentials.
// `signInAs` plays the browser: start → (Google picks an account) → callback, and returns the session cookie.
import { createGoogleAuth } from '../auth.js';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';

export function fakeGoogle(options = {}) {
  const fake = {
    next: null,                                  // the identity Google "returns" for the next code exchange
    nonce: null,
    calls: [],
    async fetchImpl(url, init) {
      const form = new URLSearchParams(init.body);
      fake.calls.push({ url, form });
      if (!fake.next) return new Response('{}', { status: 400 });
      const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600, nonce: fake.nonce, email_verified: true, sub: 'sub-1', ...fake.next };
      const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      return new Response(JSON.stringify({ id_token: `${part({ alg: 'RS256' })}.${part(claims)}.sig` }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
  };
  fake.google = createGoogleAuth({ clientId: CLIENT_ID, clientSecret: 'test-secret', fetchImpl: (u, i) => fake.fetchImpl(u, i), ...options });
  return fake;
}

/** The browser's side of one sign-in. `cookie` is the session cookie, or undefined when the sign-in was refused. */
export async function signInAs(base, fake, identity, { tamperState = false, dropCookie = false } = {}) {
  const start = await fetch(`${base}/api/auth/google/start`, { redirect: 'manual' });
  const authorize = new URL(start.headers.get('location'));
  fake.nonce = authorize.searchParams.get('nonce');
  fake.next = identity;
  const oauthCookie = start.headers.get('set-cookie')?.split(';')[0];
  const state = tamperState ? 'forged-state' : authorize.searchParams.get('state');
  const back = await fetch(`${base}/api/auth/google/callback?code=one-time-code&state=${state}`, { redirect: 'manual', headers: dropCookie || !oauthCookie ? {} : { Cookie: oauthCookie } });
  const cookies = back.headers.getSetCookie().map(c => c.split(';')[0]);
  return { start, authorize, location: back.headers.get('location'), cookie: cookies.find(c => c.startsWith('ff_session=') && c.length > 'ff_session='.length) };
}
