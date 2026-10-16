import test from 'node:test';
import assert from 'node:assert/strict';
import { matchEntity, extractClaimsLocal, mapModelClaims, judgeClaim, similarity, findCopies, headline } from '../features/rumor.js';

const NOW = Date.parse('2026-10-14T12:00:00Z');
const entities = [
  { entity_key: 'road-1', name: 'Bridge Road', entity_type: 'road' }, { entity_key: 'road-2', name: 'Hill Road', entity_type: 'road' },
  { entity_key: 'shel-1', name: 'Govt School Shelter', entity_type: 'shelter' }, { entity_key: 'zone-1', name: 'Rangapani village', entity_type: 'evacuation_zone' }
];
const tracked = new Set(['road-1|accessibility', 'road-2|accessibility', 'shel-1|operational_status', 'shel-1|capacity_remaining', 'zone-1|evacuation_status']);
const vocabulary = new Map([
  ['accessibility', { variable_key: 'accessibility', display_name: 'Accessibility', value_kind: 'categorical', allowed_values: ['open', 'restricted', 'blocked'] }],
  ['capacity_remaining', { variable_key: 'capacity_remaining', display_name: 'Capacity remaining', value_kind: 'count', allowed_values: null }]
]);
const item = (o = {}) => ({ entity_key: 'road-1', name: 'Bridge Road', variable_key: 'accessibility', variable_name: 'Accessibility', state: 'fresh', value: 'blocked', raw_value: 'blocked', observed_end: '2026-10-14T10:40:00Z', age_seconds: 4800, source: 'District feed', ...o });

test('places are matched by full name, or by a distinctive unique word', () => {
  assert.equal(matchEntity('Bridge Road is under water', entities).entity_key, 'road-1');
  assert.equal(matchEntity('hill rd closed', entities).entity_key, 'road-2');
  assert.equal(matchEntity('the road is closed', entities), null);        // "road" alone names no place
  assert.equal(matchEntity('Rangapani is being evacuated', entities).entity_key, 'zone-1');
});

test('a place is found without its bracketed label, and a short code with a digit counts as a distinctive word', () => {
  const named = [{ entity_key: 'road-r12', name: 'Road R12 (fictional)', entity_type: 'road' }, { entity_key: 'shelter-a', name: 'Shelter A (fictional)', entity_type: 'shelter' }];
  assert.equal(matchEntity('Is Road R12 open?', named).entity_key, 'road-r12');
  assert.equal(matchEntity('what about r12', named).entity_key, 'road-r12');
  assert.equal(matchEntity('the label alone matches nothing: fictional', named), null);       // "fictional" is in every name, so it names no place
  assert.equal(matchEntity('the road is closed', named), null);
});

test('rule-based reading finds place, property and value, and only for tracked properties', () => {
  const c = extractClaimsLocal('URGENT forward: Bridge Road is closed since 10:15. Govt School Shelter is full. 40 beds left at Govt School Shelter.', { entities, tracked });
  assert.deepEqual(c.map(x => [x.entity_key, x.variable_key, x.value]), [['road-1', 'accessibility', 'blocked'], ['shel-1', 'operational_status', 'full_intake_paused'], ['shel-1', 'capacity_remaining', 40]]);
  assert.equal(extractClaimsLocal('Hill Road is closed', { entities, tracked: new Set() }).length, 0);
});

test('model-extracted claims are mapped by our code; anything unmatched is reported as unmapped, not guessed', () => {
  const out = mapModelClaims([
    { quote: 'पुल सड़क बंद है', place: 'Bridge Road', property: 'road access', value: 'closed', time_phrase: '3 hours ago' },
    { quote: 'x', place: 'Nowhere Lane', property: 'road access', value: 'closed' },
    { quote: 'y', place: 'Bridge Road', property: 'weather mood', value: 'bad' },
    { quote: 'z', place: 'Bridge Road', property: 'Accessibility', value: 'teleported' }
  ], { entities, vocabulary, tracked });
  assert.deepEqual([out[0].entity_key, out[0].variable_key, out[0].value], ['road-1', 'accessibility', 'blocked']);
  assert.ok(out[1].unmapped && out[2].unmapped && out[3].unmapped);
});

test('verdicts compare with what we hold and never say true or false', () => {
  const j = (claim, it, history = []) => judgeClaim({ entity_key: 'road-1', variable_key: 'accessibility', time_phrase: '', ...claim }, { item: it, history, tz: 'UTC', nowMs: NOW });
  assert.equal(j({ value: 'blocked' }, item()).verdict, 'matches_latest');
  assert.equal(j({ value: 'blocked' }, item({ state: 'stale', age_seconds: 5 * 3600 })).verdict, 'matches_but_stale');
  assert.equal(j({ value: 'open' }, item()).verdict, 'conflicts');
  const older = [{ value: 'open', observed_end: '2026-10-14T07:00:00Z', review_state: 'accepted' }];
  assert.equal(j({ value: 'open' }, item(), older).verdict, 'outdated');
  assert.equal(j({ value: 'open', time_phrase: 'just now' }, item(), older).verdict, 'newer_than_ours');
  assert.equal(j({ value: 'open' }, item({ state: 'no_report', value: null }), [{ value: 'open', observed_end: '2026-10-14T11:00:00Z', review_state: 'pending' }]).verdict, 'unreviewed_report');
  assert.equal(j({ value: 'open' }, null).verdict, 'no_evidence');
  for (const r of [j({ value: 'blocked' }, item()), j({ value: 'open' }, item()), j({ value: 'open' }, null)]) assert.ok(!/\b(true|false|fake|hoax|fact[- ]check)/i.test(r.explanation));
});

test('numeric capacity claims allow a tolerance', () => {
  const cap = { entity_key: 'shel-1', variable_key: 'capacity_remaining', time_phrase: '' };
  const it = item({ entity_key: 'shel-1', name: 'Shelter', variable_key: 'capacity_remaining', value: '120', raw_value: 120 });
  assert.equal(judgeClaim({ ...cap, value: 125 }, { item: it, history: [], tz: 'UTC', nowMs: NOW }).verdict, 'matches_latest');
  assert.equal(judgeClaim({ ...cap, value: 20 }, { item: it, history: [], tz: 'UTC', nowMs: NOW }).verdict, 'conflicts');
});

test('copy check finds reworded copies of a held report but not unrelated text', () => {
  const held = [{ source: 'News desk', observed_end: '2026-10-14T09:00:00Z', text: 'Bridge Road has been closed to all traffic after the river rose overnight' }];
  assert.ok(similarity('Bridge Road has been closed to all traffic after the river rose overnight!!', held[0].text) > 0.9);
  assert.equal(findCopies('Bridge Road has been closed to all traffic after the river rose overnight please share', held).length, 1);
  assert.equal(findCopies('Tea stall opens at nine near the market square today', held).length, 0);
});

test('headline summarises verdicts and mentions copying', () => {
  assert.match(headline([{ verdict: 'matches_latest' }, { verdict: 'outdated' }], [{}]), /1 match our newest reports; 1 describe something that has since changed\. The wording closely copies/);
  assert.match(headline([], []), /could not find a claim/);
});

test('a negated state is never read as the plain state', () => {
  const read = text => extractClaimsLocal(text, { entities, tracked });
  // the bug: "is not open" used to be read as open and matched a report that says open
  for (const text of ['Bridge Road is not open.', 'Bridge Road is no longer open', "Bridge Road isn't open", 'Bridge Road is not yet open', 'Bridge Road is not closed', 'Hill Road is not blocked']) {
    const [claim] = read(text);
    assert.ok(claim.unmapped && claim.value === undefined, text);          // reported as not matched, never as open/blocked
  }
  assert.equal(read('Govt School Shelter is not accepting more people')[0].value, 'full_intake_paused');   // "not accepting" is itself the full wording
  assert.equal(read('Bridge Road is open')[0].value, 'open');
  assert.equal(read('Bridge Road is closed')[0].value, 'blocked');
  assert.equal(read('Bridge Road is not closed but Hill Road is open').length, 1);       // one sentence, one claim: the negated one is not guessed at
  // the model path: a claim the model marks negated is not mapped either
  const out = mapModelClaims([{ quote: 'Bridge Road is not open', place: 'Bridge Road', property: 'road access', value: 'open', negated: true },
    { quote: 'Bridge Road is open', place: 'Bridge Road', property: 'road access', value: 'open', negated: false }], { entities, vocabulary, tracked });
  assert.ok(out[0].unmapped);
  assert.equal(out[1].value, 'open');
});
