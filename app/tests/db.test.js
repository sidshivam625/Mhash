import test from 'node:test';
import assert from 'node:assert/strict';
import { database, loginOf } from '../db.js';

const urls = login => Object.fromEntries(['READ', 'INGEST', 'REVIEW'].map(k => [`APP_${k}_DATABASE_URL`, `postgresql://${login}:pw@127.0.0.1:5432/fftrust`]));

test('the login name is read from ordinary and Cloud SQL socket URLs', () => {
  assert.equal(loginOf('postgresql://svc_read:p%40ss@127.0.0.1:55432/fftrust'), 'svc_read');
  assert.equal(loginOf('postgres://svc%5Fread@host/db'), 'svc_read');
  assert.equal(loginOf('postgresql://svc_read:pw@/fftrust?host=/cloudsql/proj:asia-south1:feelfree-db'), 'svc_read');
  assert.equal(loginOf('not a url'), '');
});

test('a Cloud SQL socket URL is accepted for the three service logins', async () => {
  const env = Object.fromEntries(['READ', 'INGEST', 'REVIEW'].map(k => [`APP_${k}_DATABASE_URL`, `postgresql://svc_${k.toLowerCase()}:pw@/fftrust?host=/cloudsql/proj:asia-south1:feelfree-db`]));
  const db = database(env);
  await db.close();
});

test('owner and superuser logins are still refused, whatever the URL form', () => {
  for (const login of ['ft_owner', 'postgres']) assert.throws(() => database(urls(login)), /cannot use a database owner/);
  assert.throws(() => database({ ...urls('svc_read'), APP_REVIEW_DATABASE_URL: 'postgresql://postgres:pw@/fftrust?host=/cloudsql/p:r:i' }), /cannot use a database owner/);
  assert.throws(() => database({}), /Missing APP_READ_DATABASE_URL/);
});
