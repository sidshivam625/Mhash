import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateImage } from '../features/public.js';
import { createApp } from '../server.js';

test('validateImage strictly validates base64, size limits, and image file signatures', () => {
  // 1. Missing or non-object input
  assert.throws(() => validateImage(null), /screenshot under 3 MB/);
  assert.throws(() => validateImage('not-an-object'), /screenshot under 3 MB/);
  assert.throws(() => validateImage({ mime: 'image/png' }), /screenshot under 3 MB/);

  // 2. Unsupported mime types
  assert.throws(() => validateImage({ mime: 'image/gif', data: 'R0lGODlh' }), /screenshot under 3 MB/);
  assert.throws(() => validateImage({ mime: 'text/html', data: 'PGh0bWw+' }), /screenshot under 3 MB/);

  // 3. Corrupt or non-base64 characters
  assert.throws(() => validateImage({ mime: 'image/png', data: '!!!notbase64@@@' }), /screenshot under 3 MB/);
  assert.throws(() => validateImage({ mime: 'image/png', data: 'abc' }), /screenshot under 3 MB/); // bad padding

  // 4. Empty payload
  assert.throws(() => validateImage({ mime: 'image/png', data: '' }), /screenshot under 3 MB/);

  // 5. Oversized payload (> 3 MiB)
  const hugeBuf = Buffer.alloc(3 * 1024 * 1024 + 100);
  hugeBuf[0] = 0x89; hugeBuf[1] = 0x50; hugeBuf[2] = 0x4E; hugeBuf[3] = 0x47;
  hugeBuf[4] = 0x0D; hugeBuf[5] = 0x0A; hugeBuf[6] = 0x1A; hugeBuf[7] = 0x0A;
  assert.throws(() => validateImage({ mime: 'image/png', data: hugeBuf.toString('base64') }), /screenshot under 3 MB/);

  // 6. Magic signature mismatch: claim PNG but provide JPEG bytes
  const jpegBytes = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]);
  assert.throws(() => validateImage({ mime: 'image/png', data: jpegBytes.toString('base64') }), /does not match PNG format/);

  // 7. Magic signature mismatch: claim JPEG but provide random bytes
  const randomBytes = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04]);
  assert.throws(() => validateImage({ mime: 'image/jpeg', data: randomBytes.toString('base64') }), /does not match JPEG format/);

  // 8. Magic signature mismatch: claim WebP but provide random bytes
  assert.throws(() => validateImage({ mime: 'image/webp', data: randomBytes.toString('base64') }), /does not match WebP format/);

  // 9. Valid PNG signature
  const validPngBuf = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D]);
  const pngResult = validateImage({ mime: 'image/png', data: validPngBuf.toString('base64') });
  assert.equal(pngResult.mime, 'image/png');
  assert.equal(pngResult.data, validPngBuf.toString('base64'));

  // 10. Valid JPEG signature
  const validJpegBuf = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]);
  const jpegResult = validateImage({ mime: 'image/jpeg', data: validJpegBuf.toString('base64') });
  assert.equal(jpegResult.mime, 'image/jpeg');

  // 11. Valid WebP signature (RIFF ... WEBP)
  const validWebpBuf = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x20, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP'),
    Buffer.from('VP8 ')
  ]);
  const webpResult = validateImage({ mime: 'image/webp', data: validWebpBuf.toString('base64') });
  assert.equal(webpResult.mime, 'image/webp');
});

test('HTTP server protects against body overflows and rate limits incident endpoints', async t => {
  const token = 'test-token-for-rate-limiting-checks';
  let overviewCalls = 0;
  const workspace = {
    overview: async () => { overviewCalls++; return { cards: [], evidence: [] }; },
    sources: async () => [],
    checks: async () => [],
    incident: async () => ({ incident_key: 'demo-flood-01', visibility: 'public', data_mode: 'live' }),
    permitted: () => {}
  };
  const webRoot = await mkdtemp(path.join(tmpdir(), 'ff-sec-'));
  await writeFile(path.join(webRoot, 'index.html'), '<!doctype html><title>SIGNAL app</title>');
  t.after(() => rm(webRoot, { recursive: true, force: true }));

  const app = createApp({
    workspace,
    webRoot,
    accounts: [{ token, role: 'analyst', name: 'Analyst', incidents: ['demo-flood-01'], actor_key: 'workspace-analyst' }],
    rates: { read: 3, write: 5, login: 5, ai: 5 } // tight read rate of 3 requests per minute
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => app.close(resolve)));

  const base = `http://127.0.0.1:${app.address().port}`;
  const get = (url, cookie) => fetch(base + url, { headers: cookie ? { Cookie: cookie } : {} });

  // 1. Rate limiting on overview endpoint (rate.read = 3)
  const r1 = await get('/api/incidents/demo-flood-01/overview');
  assert.equal(r1.status, 200);
  const r2 = await get('/api/incidents/demo-flood-01/overview');
  assert.equal(r2.status, 200);
  const r3 = await get('/api/incidents/demo-flood-01/overview');
  assert.equal(r3.status, 200);
  const r4 = await get('/api/incidents/demo-flood-01/overview');
  assert.equal(r4.status, 429); // 4th request exceeds rate limit

  // 2. Request body size limit
  const postBig = (url, bodyStr) => fetch(base + url, {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: bodyStr
  });
  // Request exceeding 300 KiB default body limit
  const hugeJson = JSON.stringify({ token, filler: 'x'.repeat(350 * 1024) });
  const overflow = await postBig('/api/session', hugeJson);
  assert.equal(overflow.status, 413);
});
