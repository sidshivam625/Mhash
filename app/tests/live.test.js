import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { loadConfig } from '../config.js';
import { createLiveBridge } from '../features/live.js';

async function rig(env = {}, { voice = true, staff = false } = {}) {
  const cfg = loadConfig({ LIVE_ENABLED: 'true', ...env });
  const seen = { audio: [], responses: [], closed: false, system: null, tools: null, emit: null, tool: [] };
  const features = { features: () => ({ voice }), askTool: async (key, name, args) => { seen.tool.push([key, name, args]); return { found: true, lines: ['Bridge Road: Accessibility blocked, reported 10:40 (1.3 h ago)'] }; } };
  const ai = { provider: 'fake', budget: { take() {} }, live: { model: 'm', connect: async ({ system, tools, onEvent }) => { Object.assign(seen, { system, tools, emit: onEvent }); return { sendAudio: b => seen.audio.push(b), sendToolResponses: r => seen.responses.push(r), close: () => { seen.closed = true; } }; } } };
  const server = http.createServer(), usage = [];
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const staffAssistant = staff ? { execute: async (name, args, context) => {
    seen.tool.push([context.key, name, args]);
    return { lines: ['North bridge: two reports disagree.'], widgets: [{ type: 'disagreements', data: { cards: [] }, evidence_ids: [17, 19] }] };
  } } : null;
  const bridge = createLiveBridge({ features, staffAssistant, userOf: req => req.headers.cookie === 'staff=1'
    ? { role: 'analyst', incidents: ['flood-1'] } : null, ai, cfg, getOrigin: () => origin, clientIp: () => '1.1.1.1', onUsage: u => usage.push(u) });
  server.on('upgrade', bridge.handle);
  const connect = (query = 'incident=flood-1&lang=hi', headers = { Origin: origin }, path = '/api/live') => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}${path}?${query}`, { headers });
    const frames = []; ws.on('message', (d, bin) => frames.push(bin ? { bin: d } : JSON.parse(d.toString())));
    ws.on('open', () => resolve({ ws, frames })); ws.on('unexpected-response', (_, res) => resolve({ status: res.statusCode })); ws.on('error', reject);
  });
  const stop = async () => { bridge.close(); await new Promise(r => server.close(r)); };
  return { seen, connect, stop, usage, origin };
}
const until = async (fn, ms = 2000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 10)); } };

test('upgrades are refused for the wrong origin, a bad language, or when voice is off', async () => {
  const r = await rig();
  assert.equal((await r.connect('incident=flood-1&lang=hi', { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await r.connect('incident=flood-1&lang=xx')).status, 400);
  assert.equal((await r.connect('incident=bad key!&lang=hi')).status, 400);
  await r.stop();
  const off = await rig({}, { voice: false });
  assert.equal((await off.connect()).status, 503);
  await off.stop();
});

test('audio flows both ways; tools run on the server; a bad spoken answer is flagged', async () => {
  const r = await rig();
  const { ws, frames } = await r.connect();
  await until(() => frames.some(f => f.type === 'ready'));
  assert.match(r.seen.system, /Speak in Hindi/); assert.equal(r.seen.tools.length, 7);          // the voice assistant shares the Ask tools, including list_places and compare_reports
  ws.send(Buffer.from([1, 2, 3, 4]));
  await until(() => r.seen.audio.length === 1); assert.deepEqual([...r.seen.audio[0]], [1, 2, 3, 4]);
  r.seen.emit({ type: 'audio', data: Buffer.from([9, 9]), sampleRate: 24000 });
  await until(() => frames.some(f => f.bin)); assert.deepEqual([...frames.find(f => f.bin).bin], [9, 9]);
  r.seen.emit({ type: 'toolCall', calls: [{ id: 'c1', name: 'get_status', args: { place: 'Bridge Road', extra: 'x'.repeat(500) } }] });
  await until(() => r.seen.responses.length === 1);
  assert.equal(r.seen.responses[0][0].id, 'c1'); assert.deepEqual(r.seen.tool[0].slice(0, 2), ['flood-1', 'get_status']);
  assert.equal(r.seen.tool[0][2].extra.length, 80);   // arguments are length-capped
  assert.ok(frames.some(f => f.type === 'tool' && f.lines[0].startsWith('Bridge Road')));
  r.seen.emit({ type: 'transcript', role: 'assistant', text: 'Bridge Road is safe to use.' });
  r.seen.emit({ type: 'turnComplete' });
  await until(() => frames.some(f => f.type === 'flag'));
  assert.deepEqual(frames.find(f => f.type === 'flag').reasons, ['reassurance']);
  ws.send(JSON.stringify({ type: 'stop' }));
  await until(() => r.seen.closed); assert.equal(r.usage.at(-1).feature, 'live');
  await r.stop();
});

test('a clean answer is not flagged, and oversized audio frames are dropped', async () => {
  const r = await rig();
  const { ws, frames } = await r.connect();
  await until(() => frames.some(f => f.type === 'ready'));
  r.seen.emit({ type: 'transcript', role: 'assistant', text: 'The newest report is 1.3 hours old.' });
  r.seen.emit({ type: 'turnComplete' });
  await until(() => frames.some(f => f.type === 'turn'));
  assert.ok(!frames.some(f => f.type === 'flag'));
  ws.send(Buffer.alloc(100_000));            // above maxPayload: the socket is closed by the server
  await until(() => ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING);
  assert.equal(r.seen.audio.length, 0);
  await r.stop();
});

test('per-address session cap is enforced and released on close', async () => {
  const r = await rig({ LIVE_MAX_PER_IP: '1' });
  const a = await r.connect(); await until(() => a.frames.some(f => f.type === 'ready'));
  assert.equal((await r.connect()).status, 429);
  a.ws.close(); await until(() => r.seen.closed);
  const b = await r.connect(); assert.ok(b.ws);
  b.ws.close(); await r.stop();
});

test('staff voice requires a session and sends tool widgets with the spoken facts', async () => {
  const r = await rig({}, { staff: true });
  assert.equal((await r.connect('incident=flood-1&lang=en', { Origin: r.origin }, '/api/staff/live')).status, 403);
  const { ws, frames } = await r.connect('incident=flood-1&lang=en&entity=bridge-1', { Origin: r.origin, Cookie: 'staff=1' }, '/api/staff/live');
  await until(() => frames.some(f => f.type === 'ready'));
  assert.match(r.seen.system, /Selected place key: bridge-1/);
  assert(r.seen.tools.some(tool => tool.name === 'get_disagreements'));
  r.seen.emit({ type: 'toolCall', calls: [{ id: 's1', name: 'get_disagreements', args: {} }] });
  await until(() => frames.some(f => f.type === 'tool'));
  assert.deepEqual(frames.find(f => f.type === 'tool').widgets[0].evidence_ids, [17, 19]);
  assert.deepEqual(r.seen.responses[0][0].result.lines, ['North bridge: two reports disagree.']);
  ws.close();
  await until(() => r.seen.closed);
  assert.equal(r.usage.at(-1).feature, 'staff_live');
  await r.stop();
});
