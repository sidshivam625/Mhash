import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStaticHandler } from '../static.js';

async function site() {
  const parent = await mkdtemp(path.join(tmpdir(), 'ff-web-'));
  const root = path.join(parent, 'dist');
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>app</title>');
  await writeFile(path.join(root, 'assets', 'app-abc123.js'), 'console.log(1)');
  await writeFile(path.join(root, 'assets', 'map-worker-abc123.mjs'), 'self.onmessage=()=>{}');
  await writeFile(path.join(parent, 'secret.txt'), 'secret');       // a sibling of the web root: must stay unreachable
  return { serve: createStaticHandler(root), cleanup: () => rm(parent, { recursive: true, force: true }) };
}

test('serves built files with the right type and caching', async () => {
  const { serve, cleanup } = await site();
  const js = await serve('/assets/app-abc123.js');
  assert.equal(js.status, 200); assert.match(js.headers['Content-Type'], /javascript/); assert.match(js.headers['Cache-Control'], /immutable/);
  assert.equal((await serve('/index.html')).headers['Cache-Control'], 'no-cache');
  // The map's web worker is a module file; a browser refuses a module script served as octet-stream.
  assert.match((await serve('/assets/map-worker-abc123.mjs')).headers['Content-Type'], /javascript/);
  await cleanup();
});

test('client-side routes get index.html, missing assets get 404, and /api is left alone', async () => {
  const { serve, cleanup } = await site();
  for (const route of ['/', '/for-you', '/c/FF-ABCD2345']) {
    const r = await serve(route);
    assert.equal(r.status, 200); assert.match(String(r.body), /<title>app/);
  }
  assert.equal((await serve('/assets/missing.js')).status, 404);
  assert.equal(await serve('/api/features'), null);
  assert.equal(await serve('/api'), null);
  await cleanup();
});

test('path traversal and odd encodings cannot escape the web root', async () => {
  const { serve, cleanup } = await site();
  for (const attempt of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/%00.js', '/.env', '/assets/.hidden.js', '/%E0%A4%A']) {
    const r = await serve(attempt);
    assert.ok(r, attempt);
    assert.ok(!String(r.body).includes('secret'), attempt);
    assert.notEqual(r.headers['Content-Type'], undefined);
  }
  await cleanup();
});

test('an unbuilt web app says how to build it instead of failing silently', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ff-empty-'));
  const r = await createStaticHandler(root)('/');
  assert.equal(r.status, 503); assert.match(r.body, /npm run web:build/);
  await rm(root, { recursive: true, force: true });
});
