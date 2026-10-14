import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createAi, AiUnavailableError } from '../ai/index.js';
import { Budget } from '../ai/budget.js';
import { createGoogleProvider, withRetry, normalizeLiveMessage, isTransient } from '../ai/google.js';
import { validateGrounded, unknownNumbers, wordingViolations } from '../ai/guard.js';

const vertex = (extra = {}) => loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'demo', ...extra });
const noSleep = () => Promise.resolve();

test('budget enforces a per-address rate and a daily ceiling', () => {
  let t = Date.parse('2026-10-14T12:00:00Z');
  const b = new Budget({ dailyCalls: 5, perIpPerMinute: 2 }, () => t);
  b.take('a'); b.take('a');
  assert.throws(() => b.take('a'), e => e.reason === 'rate_limit' && e.status === 429);
  t += 61000; b.take('a'); b.take('b'); b.take('b');
  assert.throws(() => b.take('c'), e => e.reason === 'daily_limit');
  t += 86400e3; b.take('c');   // new day, ceiling resets
});

test('guard rejects reassurance, advice and numbers that are not in the facts', () => {
  assert.deepEqual(wordingViolations('Bridge Road is safe to use'), ['reassurance']);
  assert.ok(wordingViolations('Residents should leave').includes('advice'));
  assert.deepEqual(wordingViolations('The newest report is 40 min old'), []);
  assert.deepEqual(unknownNumbers('Water at 3.2 m, 40 min old', 'level 3.2 m; age 40 min'), []);
  assert.deepEqual(unknownNumbers('Water at 9 m', 'level 3.2 m'), ['9']);
  assert.equal(validateGrounded('The report is 40 min old.', ['age 40 min']).ok, true);
  assert.equal(validateGrounded('', ['x']).ok, false);
  assert.ok(validateGrounded('<b>40</b> min', ['40 min']).problems.includes('markup'));
});

test('retry covers transient failures only and never leaks provider detail', async () => {
  assert.ok(isTransient({ status: 503 }) && isTransient({ status: 429 }) && !isTransient({ status: 400 }));
  let n = 0;
  assert.equal(await withRetry(async () => { if (++n < 3) throw { status: 503 }; return 'ok'; }, { sleep: noSleep }), 'ok');
  n = 0;
  await assert.rejects(withRetry(async () => { n++; throw Object.assign(new Error('secret key abc'), { status: 400 }); }, { sleep: noSleep }),
    e => e instanceof AiUnavailableError && !/secret/.test(e.message) && n === 1);
});

test('local provider makes no calls and says so', async () => {
  const ai = createAi(loadConfig({}));
  assert.equal(ai.external, false); assert.equal(ai.allowsUserContent, false); assert.equal(ai.live, null);
  await assert.rejects(ai.text({ prompt: 'x' }), e => e.reason === 'local');
  assert.deepEqual(await ai.translate({ text: 'hello', to: 'hi' }), { text: 'hello', translated: false, model: null });
});

test('models are chosen by task from one config, with per-task overrides', () => {
  const ai = createAi(vertex({ AI_MODEL_MAIN: 'm-main', AI_MODEL_FAST: 'm-fast', AI_MODEL_TRANSLATE: 'm-tr' }), { provider: { name: 'fake' } });
  assert.equal(ai.modelFor('explain'), 'm-main');
  assert.equal(ai.modelFor('extract'), 'm-fast');
  assert.equal(ai.modelFor('translate'), 'm-tr');
});

test('json calls pass the schema, parse the answer and report usage without content', async () => {
  const seen = [], usage = [];
  const client = { models: { generateContent: async req => { seen.push(req); return { text: '{"a":1}', usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 } }; } } };
  const cfg = vertex();
  const ai = createAi(cfg, { provider: createGoogleProvider(cfg, { client, sleep: noSleep }), onUsage: u => usage.push(u) });
  const out = await ai.json({ task: 'extract', system: 's', prompt: 'p', schema: { type: 'object' }, ip: '1.1.1.1', feature: 'rumor' });
  assert.deepEqual(out.value, { a: 1 });
  assert.equal(seen[0].model, cfg.ai.models.fast);
  assert.equal(seen[0].config.responseMimeType, 'application/json');
  assert.deepEqual(seen[0].config.responseJsonSchema, { type: 'object' });
  assert.equal(usage[0].feature, 'rumor'); assert.equal(usage[0].input_tokens, 7);
  assert.ok(!JSON.stringify(usage).includes('"p"'));
});

test('bad JSON from the model becomes a typed unavailable error', async () => {
  const client = { models: { generateContent: async () => ({ text: 'not json' }) } };
  const cfg = vertex();
  const ai = createAi(cfg, { provider: createGoogleProvider(cfg, { client, sleep: noSleep }) });
  await assert.rejects(ai.json({ schema: {}, prompt: 'x' }), e => e.reason === 'bad_output');
});

test('tool loop runs only the tools we execute and echoes the model turn', async () => {
  const turns = [];
  const content = { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'get_status', args: { zone: 'z1' } }, thoughtSignature: 'sig' }] };
  const client = { models: { generateContent: async req => {
    turns.push(req.contents.length);
    return turns.length === 1
      ? { functionCalls: [{ id: 'c1', name: 'get_status', args: { zone: 'z1' } }], candidates: [{ content }] }
      : { text: 'Newest report is 40 min old.', functionCalls: undefined };
  } } };
  const cfg = vertex();
  const ai = createAi(cfg, { provider: createGoogleProvider(cfg, { client, sleep: noSleep }) });
  const out = await ai.tools({ prompt: 'q', tools: [{ name: 'get_status', description: 'd', parameters: { type: 'object' } }], execute: async (name, args) => ({ name, args, age: '40 min' }) });
  assert.equal(out.value, 'Newest report is 40 min old.');
  assert.deepEqual(out.calls.map(c => c.name), ['get_status']);
  assert.equal(turns[1], 3);   // user prompt + echoed model turn + function response
});

test('a failing tool is reported to the model, not thrown', async () => {
  let n = 0;
  const client = { models: { generateContent: async req => (++n === 1
    ? { functionCalls: [{ id: 'x', name: 'boom', args: {} }], candidates: [{ content: { role: 'model', parts: [] } }] }
    : { text: 'done' }) } };
  const cfg = vertex();
  const ai = createAi(cfg, { provider: createGoogleProvider(cfg, { client, sleep: noSleep }) });
  const out = await ai.tools({ prompt: 'q', tools: [], execute: async () => { throw new Error('db down'); } });
  assert.equal(out.value, 'done'); assert.equal(out.calls[0].result.error, 'db down');
});

test('live messages are normalized into audio, transcript, tool-call and turn events', () => {
  const events = [];
  const pcm = Buffer.from([1, 2, 3, 4]);
  normalizeLiveMessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=24000' } }] }, outputTranscription: { text: 'hi' }, turnComplete: true } }, e => events.push(e));
  normalizeLiveMessage({ toolCall: { functionCalls: [{ id: 'a', name: 'silence', args: { entity: 'x' } }] } }, e => events.push(e));
  normalizeLiveMessage({ serverContent: { interrupted: true } }, e => events.push(e));
  assert.deepEqual(events.map(e => e.type), ['audio', 'transcript', 'turnComplete', 'toolCall', 'interrupted']);
  assert.deepEqual([...events[0].data], [1, 2, 3, 4]); assert.equal(events[0].sampleRate, 24000);
  assert.deepEqual(events[3].calls, [{ id: 'a', name: 'silence', args: { entity: 'x' } }]);
});
