import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';
import { askText, routeQuestion, TOOLS } from '../features/ask.js';

const entities = [{ entity_key: 'road-1', name: 'Bridge Road', entity_type: 'road' }, { entity_key: 'shel-1', name: 'Govt School Shelter', entity_type: 'shelter' }];
const LINE = 'Bridge Road: Accessibility blocked, reported 10:40 UTC (1.3 h ago)';
const features = () => {
  const calls = [];
  return { calls, lang: (cur, l) => l ?? 'en', current: async () => ({ snapshot: { entities }, tz: 'UTC' }),
    askTool: async (key, name, args) => { calls.push([name, args]); return { found: true, lines: [LINE] }; } };
};

test('the keyword router picks a tool without a model', () => {
  assert.equal(routeQuestion('Is Bridge Road open?', entities).name, 'get_status');
  assert.equal(routeQuestion('what changed in the last 5 hours', entities).args.hours, 5);
  assert.equal(routeQuestion('nobody has reported on the bridge', entities).name, 'silence');
  assert.equal(routeQuestion('hello', entities).name, 'list_attention');
});

test('without AI, a question is answered from the tool output, in English, and says so', async () => {
  const f = features(), cfg = loadConfig({});
  const r = await askText({ features: f, ai: createAi(cfg), cfg, key: 'k', question: 'Is Bridge Road open?', lang: 'hi', ip: '1' });
  assert.equal(r.mode, 'rules'); assert.equal(r.answer, LINE); assert.equal(r.translated, false); assert.equal(r.language, 'en');
});

test('with AI: the model calls the read-only tools, its English answer is checked, then translated', async () => {
  const f = features(), cfg = loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'p', AI_SEND_USER_CONTENT: 'true' });
  const provider = { name: 'fake',
    tools: async ({ execute, tools, prompt }) => { assert.equal(tools.length, 5); assert.match(prompt, /<question>/); await execute('get_status', { place: 'Bridge Road' }); return { value: 'Bridge Road is reported blocked, 1.3 h ago.', calls: [{ name: 'get_status' }] }; },
    text: async () => ({ value: 'अनुवाद' }) };
  const r = await askText({ features: f, ai: createAi(cfg, { provider }), cfg, key: 'k', question: 'क्या पुल सड़क खुली है?', lang: 'hi', ip: '1' });
  assert.equal(r.mode, 'ai'); assert.equal(r.answer, 'अनुवाद'); assert.equal(r.answer_en, 'Bridge Road is reported blocked, 1.3 h ago.'); assert.equal(r.translated, true);
  assert.deepEqual(f.calls, [['get_status', { place: 'Bridge Road' }]]); assert.deepEqual(r.lines, [LINE]);
});

test('an answer with reassurance, an invented number, or no tool call is replaced by the facts', async () => {
  const cfg = loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'p', AI_SEND_USER_CONTENT: 'true' });
  for (const [value, callTool] of [['The bridge is safe to cross.', true], ['It was blocked 9 h ago.', true], ['It is blocked.', false]]) {
    const f = features();
    const provider = { name: 'fake', tools: async ({ execute }) => { if (callTool) await execute('get_status', { place: 'Bridge Road' }); return { value, calls: callTool ? [{ name: 'get_status' }] : [] }; } };
    const r = await askText({ features: f, ai: createAi(cfg, { provider }), cfg, key: 'k', question: 'Is the bridge open?', lang: 'en', ip: '1' });
    assert.equal(r.mode, 'rules', value); assert.equal(r.answer, LINE);
  }
});

test('the model is offered exactly the five read-only tools', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['get_status', 'list_attention', 'what_changed', 'silence', 'route_status']);
});
