import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';
import { groundedText } from '../features/grounded.js';
import { explainFacts, factsTemplate, briefFacts } from '../features/explain.js';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const vocab = new Map([['accessibility', { variable_key: 'accessibility', display_name: 'Accessibility', unit_symbol: null }]]);
const item = (o = {}) => ({ id: 'b|accessibility|', entity_key: 'b', name: 'Bridge Road', variable_key: 'accessibility', variable_name: 'Accessibility', scope_key: '', state: 'stale', value: 'open',
  observed_end: '2026-10-14T08:50:00Z', age_seconds: 11400, limit_seconds: 10800, threshold_basis: 'expert_assumption', source: 'District feed', verified_origins: 0, conflict: null, newer_unreviewed: null, stale_at: null, ...o });
const fakeAi = (answer, { fail = false } = {}) => {
  const cfg = loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'p' });
  const calls = [];
  const provider = { name: 'fake', text: async ({ model, system, prompt }) => { calls.push({ model, prompt }); if (fail) throw Object.assign(new Error('x'), { reason: 'provider' }); return { value: typeof answer === 'function' ? answer(prompt) : answer }; } };
  return { cfg, ai: createAi(cfg, { provider }), calls };
};

test('explain facts state the age, the limit and where the limit comes from', () => {
  const facts = explainFacts({ item: item(), evidence: [], vocabulary: vocab, tz: 'UTC', nowMs: NOW });
  assert.match(facts[0], /newest accepted report says Accessibility for Bridge Road is open\. It was observed 08:50 UTC, which is 3\.2 h ago, and came from District feed/);
  assert.match(facts[1], /expert assumption, not a measured fact/);
  assert.ok(facts.some(f => /past that limit/.test(f)));
  assert.ok(facts.some(f => /no independently verified origin/.test(f)));
});

test('local provider: the template is used, in English, and says why', async () => {
  const cfg = loadConfig({}), ai = createAi(cfg);
  const facts = ['A is 1.', 'B is 2.'];
  const r = await groundedText({ ai, cfg, facts, ask: 'x', template: factsTemplate(facts), lang: 'hi' });
  assert.equal(r.mode, 'template'); assert.equal(r.fallback_reason, 'AI not connected'); assert.equal(r.translated, false); assert.equal(r.text, 'A is 1. [1] B is 2. [2]');
});

test('a grounded model answer is accepted; the same call is translated and labelled', async () => {
  const { ai, cfg, calls } = fakeAi(p => (/Target language/.test(p) ? 'अनुवादित [1]' : 'The newest report is 3.2 h old and past its limit [1][2].'));
  const facts = ['Report age is 3.2 h.', 'Limit is 3 h.'];
  const r = await groundedText({ ai, cfg, facts, ask: 'Explain', template: 't', lang: 'hi' });
  assert.equal(r.mode, 'ai'); assert.equal(r.translated, true); assert.equal(r.text, 'अनुवादित [1]'); assert.equal(r.language, 'hi');
  assert.equal(calls.length, 2);
});

test('answers that add numbers, reassurance, advice, or missing/invalid citations fall back to the template', async () => {
  const facts = ['Report age is 3.2 h.', 'Limit is 3 h.'];
  for (const [answer, why] of [
    ['It is 9 h old [1].', /numbers not in the evidence/],
    ['The road is safe to use [1].', /reassurance/],
    ['You should avoid it [1].', /advice/],
    ['It is 3.2 h old.', /no citations/],
    ['It is old [7].', /does not exist/]
  ]) {
    const { ai, cfg } = fakeAi(answer);
    const r = await groundedText({ ai, cfg, facts, ask: 'x', template: 'TEMPLATE', lang: 'en' });
    assert.equal(r.mode, 'template', answer); assert.equal(r.text, 'TEMPLATE'); assert.match(r.fallback_reason, why, answer);
  }
});

test('provider failure and template mode both fall back without throwing', async () => {
  const bad = fakeAi('x', { fail: true });
  assert.equal((await groundedText({ ai: bad.ai, cfg: bad.cfg, facts: ['a'], ask: 'x', template: 'T' })).fallback_reason, 'provider');
  const cfg = loadConfig({ AI_PROVIDER: 'vertex', GOOGLE_CLOUD_PROJECT: 'p', AI_EXPLAIN_MODE: 'template' });
  const r = await groundedText({ ai: createAi(cfg, { provider: { name: 'f' } }), cfg, facts: ['a'], ask: 'x', template: 'T' });
  assert.equal(r.fallback_reason, 'template mode');
});

test('the brief only talks about the places the person follows', () => {
  const items = [item({ state: 'fresh', age_seconds: 600, observed_end: '2026-10-14T11:50:00Z' }), item({ entity_key: 'other', name: 'Other Road', state: 'fresh', observed_end: '2026-10-14T11:50:00Z' })];
  const facts = briefFacts({ items, changes: [{ entity_key: 'b', text: 'Bridge Road: Accessibility was open, now closed.' }, { entity_key: 'other', text: 'Other changed.' }], silent: [], places: ['b'], tz: 'UTC', nowMs: NOW, sinceMs: NOW - 3 * 3600e3 });
  assert.ok(facts[0].includes('1 of your places changed')); assert.ok(!facts.join(' ').includes('Other'));
});
