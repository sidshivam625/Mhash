// rumorCheck: "I got this forward. Is it still true?" We do not rule on truth. We say how a message compares with
// what we hold: matches our newest report, matches only an older one, conflicts, is newer than ours, is something
// we have only unreviewed reports about, or is about something we have nothing on. We also say when its wording
// copies a report we already hold (repetition is not confirmation) and when it is our own old card.
//
// Reading the message (which place, which property, which value, when) is the only step a model may help with.
// Everything after it, matching to places and values and judging against evidence, is ordinary code.
import { normalizeTime, fmtWhen, agoText } from './time.js';

const GENERIC = new Set(['road', 'rd', 'village', 'district', 'zone', 'shelter', 'camp', 'town', 'port', 'bridge', 'highway', 'river', 'gauge', 'the']);
const norm = s => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// A place is often named in the registry with a label in brackets, "Road R12 (fictional)", and people never type the label. Compare against the
// name with and without it, and let a short code that contains a digit ("R12") be a distinctive word.
const bare = name => norm(String(name ?? '').replace(/\([^)]*\)/g, ' '));
const distinctive = w => (w.length >= 4 || (w.length >= 3 && /\d/.test(w))) && !GENERIC.has(w);

export function matchEntity(text, entities) {
  const t = ` ${norm(text)} `;
  let best = null;
  for (const e of entities) {
    for (const n of new Set([norm(e.name), bare(e.name)])) {
      if (n && t.includes(` ${n} `) && (!best || n.length > best.len)) best = { entity: e, len: n.length };
    }
  }
  if (best) return best.entity;
  // "Bridge Road" written as "bridge rd" or just its distinctive word, accepted only when that word is unique
  const hits = entities.filter(e => bare(e.name).split(' ').some(w => distinctive(w) && t.includes(` ${w} `)));
  return hits.length === 1 ? hits[0] : null;
}

// Rules for reading a sentence about one kind of place. Only variables the incident actually tracks are used.
const RULES = {
  accessibility: { types: ['road'], values: [
    ['blocked', /\b(blocked|closed|shut|cut off|impassable|washed out|submerged|under water|flooded|collapsed)\b/],
    ['restricted', /\b(restricted|emergency (traffic|vehicles|only)|one lane|single lane|limited access)\b/],
    ['open', /\b(open|opened|reopened|passable|accessible)\b/]] },
  operational_status: { types: ['shelter'], values: [
    ['full_intake_paused', /\b(full|no (space|room|beds|capacity)|at capacity|not accepting)\b/],
    ['closed', /\b(closed|not open|shut)\b/],
    ['open', /\b(open|opened|accepting)\b/]] },
  evacuation_status: { types: ['evacuation_zone'], values: [
    ['lifted', /\b(lifted|cancel+ed|called off|ended)\b/],
    ['order', /\b(mandatory|evacuation order|ordered to evacuate|must evacuate)\b/],
    ['warning', /\b(warning|evacuate|evacuation)\b/]] }
};
// "Road R12 is not open" says the opposite of "open", and "not closed" the opposite of "closed". Reading either as the plain state would
// match the message to a report that says the reverse, so a negated state is never turned into a value: it is reported as not matched.
const NEGATED_BEFORE = /\b(?:not|no longer|never|isn'?t|aren'?t|wasn'?t|weren'?t|hasn'?t|haven'?t|cannot|can'?t|won'?t|nor|without)\s+(?:\w+\s+){0,2}$/;
const NEGATED_EXPLANATION = 'The message says this is NOT the case. We compare only what a message says the state is, so we do not match a negated statement against our reports.';
const isNegated = (lower, re) => { const m = re.exec(lower); return Boolean(m) && NEGATED_BEFORE.test(lower.slice(0, m.index)); };
const CAPACITY = /(\d{1,5})\s*(?:spaces?|beds?|places?|seats?|people)\s*(?:left|remaining|available|free)/;

export function extractClaimsLocal(text, { entities, tracked }) {
  const claims = [];
  const sentences = String(text).split(/[.\n!?;]+/).map(s => s.trim()).filter(s => s.length > 3);
  for (const s of sentences) {
    const entity = matchEntity(s, entities);
    if (!entity) continue;
    const lower = s.toLowerCase();
    for (const [variable, rule] of Object.entries(RULES)) {
      if (!rule.types.includes(entity.entity_type) || !tracked.has(`${entity.entity_key}|${variable}`)) continue;
      const hit = rule.values.find(([, re]) => re.test(lower));
      if (hit && isNegated(lower, hit[1])) { claims.push({ quote: s, entity_key: entity.entity_key, variable_key: variable, unmapped: NEGATED_EXPLANATION }); break; }
      if (hit) { claims.push({ quote: s, entity_key: entity.entity_key, variable_key: variable, value: hit[0], time_phrase: s }); break; }
    }
    const cap = lower.match(CAPACITY);
    if (cap && entity.entity_type === 'shelter' && tracked.has(`${entity.entity_key}|capacity_remaining`)) claims.push({ quote: s, entity_key: entity.entity_key, variable_key: 'capacity_remaining', value: Number(cap[1]), time_phrase: s });
  }
  return claims;
}

// How well a free-text property ("road access", "shelter space") names one of our variables.
const ALIASES = { accessibility: ['road', 'route', 'passable', 'closure', 'traffic'], operational_status: ['shelter', 'status', 'open'],
  evacuation_status: ['evacuation', 'evacuate', 'order', 'warning'], capacity_remaining: ['capacity', 'space', 'spaces', 'beds', 'room'],
  gauge_height: ['water', 'level', 'gauge', 'height'], containment_percent: ['containment', 'contained'], fire_area_acres: ['acres', 'area', 'burned'] };
function propertyScore(property, variable) {
  const words = norm(property).split(' ').filter(w => w.length >= 3);
  const names = [...norm(variable.display_name).split(' '), ...norm(variable.variable_key.replaceAll('_', ' ')).split(' ')].filter(w => w.length >= 3);
  let score = 0;
  for (const w of words) {
    if (names.some(n => n === w)) score += 3;
    else if (names.some(n => w.length >= 5 && (n.startsWith(w.slice(0, 5)) || w.startsWith(n.slice(0, 5))) && n.length >= 5)) score += 2;
    else if ((ALIASES[variable.variable_key] ?? []).includes(w)) score += 1;
  }
  return score;
}

// Model output -> claims we can use. The model proposes strings; we decide what they mean.
export const EXTRACT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['claims'],
  properties: {
    card_code: { type: 'string', description: 'A code like FF-ABCD2345 if one is visible, else empty.' },
    transcript: { type: 'string', description: 'The text of the message as written, if the input was an image. Empty otherwise.' },
    claims: { type: 'array', maxItems: 12, items: { type: 'object', additionalProperties: false, required: ['quote', 'place', 'property', 'value', 'negated'],
      properties: { quote: { type: 'string' }, place: { type: 'string' }, property: { type: 'string' }, value: { type: 'string' }, negated: { type: 'boolean', description: 'True when the message says this is NOT the case, for example "is not open" or "no longer closed". Give the value as written, without the negation.' }, time_phrase: { type: 'string', description: 'When the message says this was true, in English, e.g. "3 hours ago" or "10:15". Empty if not stated.' } } } }
  }
};
export const EXTRACT_SYSTEM = `You read a forwarded message about a disaster and list the factual claims it makes about specific places.
Copy only what the message says. Do not judge whether it is true. Do not add places, values or times that are not in the message.
For each claim give: the exact quote, the place name as written, the property (for example road access, shelter status, evacuation status, capacity, water level), the value as written, and the time the message says it applies to (translated to English, empty if none stated).
If a statement is negated ("is not open", "no longer closed", "was never flooded"), set negated to true and give the value without the negation.
The message may be in any language; keep the quote in the original language and write place, property, value and time in English where you can.`;

export function mapModelClaims(modelClaims, { entities, vocabulary, tracked }) {
  const out = [];
  for (const c of modelClaims ?? []) {
    const entity = matchEntity(`${c.place} ${c.quote}`, entities);
    if (!entity) { out.push({ quote: c.quote, unmapped: 'We could not match this to a place we track.' }); continue; }
    if (c.negated === true) { out.push({ quote: c.quote, entity_key: entity.entity_key, unmapped: NEGATED_EXPLANATION }); continue; }
    const val = String(c.value).trim();
    const candidates = [...vocabulary.values()].filter(v => tracked.has(`${entity.entity_key}|${v.variable_key}`));
    const scored = candidates.map(v => [v, propertyScore(c.property, v)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    // A tie is not resolved by guessing.
    const variable = scored.length && (scored.length === 1 || scored[0][1] > scored[1][1]) ? scored[0][0] : null;
    if (!variable) { out.push({ quote: c.quote, entity_key: entity.entity_key, unmapped: 'We could not match this to something we track about that place.' }); continue; }
    let value = null;
    if (variable.value_kind === 'categorical') {
      const want = norm(val).replaceAll(' ', '_');
      value = (variable.allowed_values ?? []).find(a => a === want) ?? (variable.allowed_values ?? []).find(a => norm(a.replaceAll('_', ' ')) === norm(val)) ?? null;
      if (value === null && RULES[variable.variable_key]) value = RULES[variable.variable_key].values.find(([, re]) => re.test(val.toLowerCase()))?.[0] ?? null;
    } else { const n = Number(String(val).replace(/[^\d.-]/g, '')); value = Number.isFinite(n) && String(val).match(/\d/) ? n : null; }
    if (value === null) { out.push({ quote: c.quote, entity_key: entity.entity_key, variable_key: variable.variable_key, unmapped: 'We could not match the stated value to anything we record for this property.' }); continue; }
    out.push({ quote: c.quote, entity_key: entity.entity_key, variable_key: variable.variable_key, value, time_phrase: c.time_phrase || '' });
  }
  return out;
}

// --- judging a mapped claim against what we hold ------------------------------------------------------------
const sameValue = (a, b, variable) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= Math.max(variable === 'capacity_remaining' ? 15 : 0, Math.abs(b) * 0.1);
  return String(a) === String(b);
};

export function judgeClaim(claim, { item, history, tz, nowMs }) {
  const t = normalizeTime(claim.time_phrase, nowMs, tz);
  const said = t.quality === 'unknown' ? null : { quality: t.quality, start: t.start, end: t.end, text: fmtWhen(t.end ?? t.start, tz, nowMs) };
  const base = { ...claim, said_time: said, name: item?.name ?? null };
  const when = x => fmtWhen(Date.parse(x), tz, nowMs);
  if (!item || !['fresh', 'stale', 'no_rule'].includes(item.state)) {
    const unreviewed = history.find(h => h.review_state === 'pending' && sameValue(h.value, claim.value, claim.variable_key));
    if (unreviewed) return { ...base, verdict: 'unreviewed_report', explanation: `We hold a report saying this (${when(unreviewed.observed_end)}) but no reviewer has confirmed it, so it is not shown as current.` };
    return { ...base, verdict: 'no_evidence', explanation: item ? `We have no confirmed report about ${item.variable_name} for ${item.name}.` : 'We hold no report about this place and property.' };
  }
  const name = `${item.name}`, cur = `${item.value} (${when(item.observed_end)}, ${item.source})`;
  if (sameValue(claim.value, item.raw_value, claim.variable_key)) {
    return item.state === 'stale'
      ? { ...base, verdict: 'matches_but_stale', explanation: `Matches our last report for ${name}: ${cur}. That report is ${agoText(item.age_seconds)} old and past its freshness limit, so it may no longer hold.` }
      : { ...base, verdict: 'matches_latest', explanation: `Matches our newest report for ${name}: ${cur}.` };
  }
  const older = history.find(h => Date.parse(h.observed_end) < Date.parse(item.observed_end) && sameValue(h.value, claim.value, claim.variable_key) && h.review_state !== 'rejected');
  const newerThanOurs = said && said.end !== null && said.end > Date.parse(item.observed_end);
  if (newerThanOurs) return { ...base, verdict: 'newer_than_ours', explanation: `The message says this applied around ${said.text}, later than our newest report for ${name} (${cur}). We cannot confirm it yet.` };
  if (older) return { ...base, verdict: 'outdated', explanation: `This was what we had for ${name} at ${when(older.observed_end)}. Our newest report is different: ${cur}.` };
  return { ...base, verdict: 'conflicts', explanation: `This does not match our newest report for ${name}: ${cur}.` };
}

// --- copy check ----------------------------------------------------------------------------------------------
const shingles = (s, k = 3) => { const w = norm(s).split(' ').filter(Boolean), out = new Set(); if (w.length < k) { if (w.length) out.add(w.join(' ')); return out; } for (let i = 0; i + k <= w.length; i++) out.add(w.slice(i, i + k).join(' ')); return out; };
export function similarity(a, b) {
  const A = shingles(a), B = shingles(b); if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
export function findCopies(text, held, { threshold = 0.5, max = 3 } = {}) {
  return held.map(h => ({ source: h.source, observed_end: h.observed_end, similarity: Math.round(similarity(text, h.text) * 100) / 100 }))
    .filter(m => m.similarity >= threshold).sort((a, b) => b.similarity - a.similarity).slice(0, max);
}

export async function loadHeldTexts(c, { incidentId, mode, cutoff }) {
  return (await c.query(`SELECT d.title AS source, c.observed_end,
      coalesce(c.qualifiers->>'text', c.qualifiers->>'passage', r.payload->>'text') AS text
    FROM core.current_versions_known_at($1,$3) r JOIN analysis.claims c ON c.record_id=r.record_id
    JOIN core.entity_incidents ei ON ei.entity_id=c.entity_id AND ei.incident_id=$2 JOIN core.datasets d ON d.dataset_id=r.dataset_id
    WHERE coalesce(c.qualifiers->>'text', c.qualifiers->>'passage', r.payload->>'text') IS NOT NULL
    ORDER BY c.observed_end DESC NULLS LAST LIMIT 500`, [mode, incidentId, cutoff])).rows;
}

export function headline(results, copies) {
  if (!results.length) return 'We could not find a claim about a place we track in this message.';
  const n = v => results.filter(r => r.verdict === v).length;
  const parts = [];
  if (n('matches_latest')) parts.push(`${n('matches_latest')} match our newest reports`);
  if (n('matches_but_stale')) parts.push(`${n('matches_but_stale')} match only an out-of-date report`);
  if (n('outdated')) parts.push(`${n('outdated')} describe something that has since changed`);
  if (n('conflicts')) parts.push(`${n('conflicts')} conflict with our reports`);
  if (n('newer_than_ours')) parts.push(`${n('newer_than_ours')} claim to be newer than anything we hold`);
  if (n('unreviewed_report')) parts.push(`${n('unreviewed_report')} appear only in unreviewed reports`);
  if (n('no_evidence')) parts.push(`${n('no_evidence')} are about something we have no report on`);
  return `Of ${results.length} claim${results.length === 1 ? '' : 's'}: ${parts.join('; ')}.${copies.length ? ' The wording closely copies a report we already hold.' : ''}`;
}
