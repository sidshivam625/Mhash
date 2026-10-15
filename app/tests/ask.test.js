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
  assert.equal(routeQuestion('what needs attention?', entities).name, 'list_attention');
  assert.equal(routeQuestion('hello', entities).unsupported, true);       // it used to answer this with the attention list, whatever was asked
});

test('without AI, a question is answered from the tool output, in English, and says so', async () => {
  const f = features(), cfg = loadConfig({});
  const r = await askText({ features: f, ai: createAi(cfg), cfg, key: 'k', question: 'Is Bridge Road open?', lang: 'hi', ip: '1' });
  assert.equal(r.mode, 'rules'); assert.equal(r.answer, LINE); assert.equal(r.translated, false); assert.equal(r.language, 'en');
});

test('with AI: the model calls the read-only tools, its English answer is checked, then translated', async () => {
  const f = features(), cfg = loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'p', AI_SEND_USER_CONTENT: 'true' });
  const provider = { name: 'fake',
    tools: async ({ execute, tools, prompt }) => { assert.equal(tools.length, 7); assert.match(prompt, /<question>/); await execute('get_status', { place: 'Bridge Road' }); return { value: 'Bridge Road is reported blocked, 1.3 h ago.', calls: [{ name: 'get_status' }] }; },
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

test('the model is offered exactly these seven read-only tools', () => {
  assert.deepEqual(TOOLS.map(t => t.name), ['list_places', 'compare_reports', 'get_status', 'list_attention', 'what_changed', 'silence', 'route_status']);
});


// ---- bug #136: the question must decide the answer ------------------------------------------------------------------------------
// Report: four different questions all returned the same seven-line attention list. These pin each of them.
const demo = [{ entity_key: 'road-r12', name: 'Road R12 (fictional)', entity_type: 'road' }, { entity_key: 'shelter-a', name: 'Shelter A (fictional)', entity_type: 'shelter' },
              { entity_key: 'river-gauge-1', name: 'River gauge 1 (fictional)', entity_type: 'station' }];
const SHELTER = 'Where is the nearest public shelter?', RIVER = 'What is the latest river trend?';
const CONFLICT = 'Which reports conflict about whether Road R12 is open or blocked?', UNRELATED = 'Is the parliament wearing Jones?';

test('each question from the report goes to the tool that can answer it', () => {
  const route = q => routeQuestion(q, demo);
  assert.deepEqual([route(SHELTER).name, route(SHELTER).args], ['list_places', { kind: 'shelter' }]);
  assert.deepEqual([route(RIVER).name, route(RIVER).args], ['list_places', { kind: 'river' }]);
  assert.deepEqual([route(CONFLICT).name, route(CONFLICT).args], ['compare_reports', { place: 'Road R12 (fictional)' }]);   // "Road R12" finds "Road R12 (fictional)"
  assert.equal(route(UNRELATED).unsupported, true);
  assert.equal(new Set([SHELTER, RIVER, CONFLICT].map(q => route(q).name + JSON.stringify(route(q).args))).size, 3);          // three different questions, three different lookups
});

test('"nearest" is answered honestly: we do not know where the person is', () => {
  const r = routeQuestion(SHELTER, demo);
  assert.match(r.note, /do not know where you are/);
  assert.equal(routeQuestion('Which shelters do we track?', demo).note, undefined);
});

test('more phrasings route sensibly, and a place name always beats a general word', () => {
  const route = q => routeQuestion(q, demo);
  assert.equal(route('Is Road R12 open?').name, 'get_status');
  assert.equal(route('Where is Shelter A?').name, 'get_status');
  assert.equal(route('do any reports disagree').name, 'compare_reports');
  assert.equal(route('is anyone contradicting each other about R12').args.place, 'Road R12 (fictional)');
  assert.deepEqual(route('how is the road network').args, { kind: 'road' });
  assert.equal(route('anything that needs attention?').name, 'list_attention');
  assert.equal(route('what changed in the last 6 hours').args.hours, 6);
  assert.deepEqual(route('how do I get from River gauge 1 to Shelter A').args, { from_place: 'River gauge 1 (fictional)', to_place: 'Shelter A (fictional)' });
  assert.equal(route('how do I get from nowhere to Shelter A').name, 'get_status');          // only one place is recognised: answer about it, invent nothing
});

test('a question the rules cannot place gets an honest fallback and no tool call, not an unrelated list', async () => {
  const f = features(), cfg = loadConfig({});
  const r = await askText({ features: f, ai: createAi(cfg), cfg, key: 'k', question: UNRELATED, lang: 'en', ip: '1' });
  assert.equal(r.mode, 'rules'); assert.equal(r.unsupported, true);
  assert.deepEqual(r.calls, []); assert.deepEqual(r.lines, []); assert.deepEqual(f.calls, []);       // nothing was looked up, so nothing is pretended
  assert.match(r.answer, /cannot answer that from the evidence/);
  assert.ok(r.suggestions.length >= 4 && r.suggestions.every(s => routeQuestion(s, demo).unsupported !== true));   // every suggestion is something that works
});

test('a supported question reports the lookup it made, and the nearest note comes first', async () => {
  const f = features(), cfg = loadConfig({});
  const r = await askText({ features: { ...f, current: async () => ({ snapshot: { entities: demo }, tz: 'UTC' }) }, ai: createAi(cfg), cfg, key: 'k', question: SHELTER, lang: 'en', ip: '1' });
  assert.deepEqual(f.calls, [['list_places', { kind: 'shelter' }]]); assert.deepEqual(r.calls, ['list_places']);
  assert.match(r.lines[0], /do not know where you are/); assert.equal(r.lines[1], LINE); assert.equal(r.unsupported, undefined);
});
