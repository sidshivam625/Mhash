// Staff sign-in with a Google account (OpenID Connect, authorization-code flow with PKCE), done entirely on the server.
//
//   browser ──GET /api/auth/google/start──▶ server ──302──▶ accounts.google.com (the person picks an account)
//   browser ◀──302 /?… + session cookie──── server ◀──GET /api/auth/google/callback?code&state──── google
//
// Nothing from Google is ever handed to the page: the server exchanges the one-time code for an ID token over TLS with its
// client secret, checks it, looks the verified e-mail up in the staff list, and issues its own HttpOnly session cookie.
// No Google script runs in the browser, so the page's Content-Security-Policy does not need loosening.
//
// Who gets in is decided here and nowhere else:
//   AUTH_USERS          JSON list of people:  [{"email":"a@gmail.com","role":"analyst"},{"email":"b@gmail.com","role":"responder","incidents":["demo-flood-01"]}]
//   AUTH_DEFAULT_ROLE   optional: every verified Google account (inside AUTH_ALLOWED_DOMAINS, if set) gets this role
//   AUTH_ALLOWED_DOMAINS optional, comma separated, narrows the default role to e-mail domains
// An account that is on neither list is refused. Choosing a role in the page never grants anything.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail } from './validation.js';

const ENDPOINTS = { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' };
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const ROLES = ['analyst', 'responder'];
const ATTEMPT_SECONDS = 600;
const b64url = buffer => Buffer.from(buffer).toString('base64url');
const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

/** A sign-in that did not complete. `code` is shown to the person as a plain reason; nothing else about it leaves the server. */
export class SignInError extends Error {
  constructor(code, message) { super(message ?? code); this.code = code; }
}

// Roles share the registered actors the database already has. A person who needs their own audit identity gets an `actor_key`.
export const defaultActor = role => (role === 'analyst' ? 'workspace-analyst' : 'workspace-responder');

export function parseUsers(raw) {
  if (!raw) return [];
  let list;
  try { list = JSON.parse(raw); } catch { throw new Error('AUTH_USERS must be JSON, for example [{"email":"a@example.com","role":"analyst"}].'); }
  if (!Array.isArray(list)) throw new Error('AUTH_USERS must be a JSON list.');
  return list.map(user => {
    const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('AUTH_USERS: every entry needs an e-mail address.');
    if (!ROLES.includes(user.role)) throw new Error(`AUTH_USERS: ${email} needs role "analyst" or "responder".`);
    const incidents = user.incidents ?? ['*'];
    if (!Array.isArray(incidents) || !incidents.length || incidents.some(i => typeof i !== 'string')) throw new Error(`AUTH_USERS: ${email} has an invalid incidents list.`);
    return { email, role: user.role, incidents, actor_key: user.actor_key ?? defaultActor(user.role), name: user.name };
  });
}

/**
 * Which sign-in the server offers, from the environment:
 *   AUTH_MODE=demo                     role buttons with no sign-in (local development and supervised demos only)
 *   GOOGLE_CLIENT_ID + CLIENT_SECRET   Google sign-in
 *   neither                            staff sign-in is switched off; the public pages still work
 */
export function authFromEnv(env, { fetchImpl } = {}) {
  const id = env.GOOGLE_CLIENT_ID?.trim(), secret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (env.AUTH_MODE === 'demo') {
    if (env.APP_SECURE_COOKIES === 'true' && env.ALLOW_DEMO_ON_PUBLIC !== 'true') {
      throw new Error('AUTH_MODE=demo lets anyone who can open the site act as staff. Refusing to start on an HTTPS deployment; set ALLOW_DEMO_ON_PUBLIC=true to do it knowingly.');
    }
    return { mode: 'demo', google: null, notes: ['AUTH_MODE=demo: anyone who can reach this server can act as an analyst or responder. Use it for local development and supervised demos only.'] };
  }
  if (id && secret) {
    const users = parseUsers(env.AUTH_USERS);
    const role = env.AUTH_DEFAULT_ROLE?.trim() || null;
    if (role && !ROLES.includes(role)) throw new Error('AUTH_DEFAULT_ROLE must be analyst or responder.');
    const domains = (env.AUTH_ALLOWED_DOMAINS ?? '').split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
    const notes = users.length || role ? [] : ['Google sign-in is configured but AUTH_USERS and AUTH_DEFAULT_ROLE are empty, so no one can sign in yet.'];
    return { mode: 'google', google: createGoogleAuth({ clientId: id, clientSecret: secret, users, defaultRole: role, allowedDomains: domains, fetchImpl }), notes };
  }
  return { mode: 'none', google: null, notes: ['Staff sign-in is off: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or AUTH_MODE=demo for local development).'] };
}

export function createGoogleAuth({ clientId, clientSecret, users = [], defaultRole = null, allowedDomains = [], fetchImpl = fetch, now = Date.now }) {
  const pending = new Map();

  function accountFor({ email, name, sub }) {
    const listed = users.find(u => u.email === email);
    if (listed) return { role: listed.role, name: listed.name || name || email, email, actor_key: listed.actor_key, incidents: listed.incidents, sub };
    const domain = email.split('@')[1];
    if (defaultRole && (!allowedDomains.length || allowedDomains.includes(domain))) {
      return { role: defaultRole, name: name || email, email, actor_key: defaultActor(defaultRole), incidents: ['*'], sub };
    }
    return null;
  }

  return {
    /** Start a sign-in: the address to send the browser to, and the state to bind to that browser with a short-lived cookie. */
    begin(redirectUri) {
      for (const [key, entry] of pending) if (entry.expires < now()) pending.delete(key);
      if (pending.size >= 500) fail('Too many sign-ins in progress. Try again in a minute.', 503);
      const state = randomBytes(24).toString('base64url'), nonce = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url');
      pending.set(state, { nonce, verifier, expires: now() + ATTEMPT_SECONDS * 1000 });
      const url = new URL(ENDPOINTS.authorize);
      for (const [k, v] of Object.entries({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, nonce,
        code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', prompt: 'select_account'
      })) url.searchParams.set(k, v);
      return { url: url.toString(), state, maxAge: ATTEMPT_SECONDS };
    },

    /** Finish it: only a code from the attempt this browser started, exchanged and checked, for an account on the staff list. */
    async finish({ code, state, cookieState, redirectUri }) {
      const entry = pending.get(state);
      pending.delete(state);                                     // one use, whatever happens next
      if (!entry || entry.expires < now() || !cookieState || !sameText(cookieState, state)) throw new SignInError('expired');
      if (typeof code !== 'string' || !code || code.length > 2048) throw new SignInError('failed');
      let claims;
      try {
        const response = await fetchImpl(ENDPOINTS.token, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: entry.verifier }).toString()
        });
        if (!response.ok) throw new Error(`token endpoint answered ${response.status}`);
        const { id_token: idToken } = await response.json();
        claims = JSON.parse(Buffer.from(String(idToken).split('.')[1] ?? '', 'base64url').toString('utf8'));
      } catch (error) {
        console.warn(`Google sign-in failed during code exchange: ${error.message}`);
        throw new SignInError('failed');
      }
      // The token came straight from Google over TLS in answer to our own request, so its signature need not be re-checked;
      // what must hold is that it is for this app, this attempt, and a verified address.
      const fresh = Number.isFinite(claims.exp) && claims.exp * 1000 > now();
      if (!ISSUERS.has(claims.iss) || claims.aud !== clientId || !fresh || !sameText(claims.nonce ?? '', entry.nonce)) throw new SignInError('failed');
      if (claims.email_verified !== true || typeof claims.email !== 'string' || typeof claims.sub !== 'string') throw new SignInError('unverified');
      const account = accountFor({ email: claims.email.trim().toLowerCase(), name: typeof claims.name === 'string' ? claims.name.slice(0, 80) : '', sub: claims.sub });
      if (!account) {
        console.warn(`Google sign-in refused for ${claims.email}: not in AUTH_USERS and no AUTH_DEFAULT_ROLE applies.`);
        throw new SignInError('denied');
      }
      return account;
    }
  };
}
