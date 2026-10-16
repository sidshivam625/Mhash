// explainWhy and briefMe: both build a numbered list of facts from the evidence, then hand wording to groundedText.
// The fixed template is what is shown when no model is connected or a check fails; it is complete on its own.
import { fmtWhen, agoText } from './time.js';
import { displayValue } from './items.js';

const reviewWord = s => ({ accepted: 'reviewed and accepted', not_required: 'from a source that needs no review', pending: 'awaiting review', rejected: 'rejected by a reviewer' }[s] ?? s);

export function explainFacts({ item, evidence, vocabulary, tz, nowMs }) {
  const v = vocabulary.get(item.variable_key);
  const rows = evidence.filter(e => e.entity_key === item.entity_key && e.variable_key === item.variable_key && e.scope_key === item.scope_key);
  const when = x => (x ? fmtWhen(Date.parse(x), tz, nowMs) : 'an unknown time');
  const facts = [];
  if (item.state === 'no_report') facts.push(`No report about ${item.variable_name} for ${item.name} exists in what we have.`);
  else if (item.state === 'unconfirmed') facts.push(`Reports about ${item.variable_name} for ${item.name} exist, but none has been confirmed by a reviewer yet.`);
  else if (item.state === 'unknown_time') facts.push(`A report about ${item.variable_name} for ${item.name} exists but does not say when it was observed, so its age cannot be judged.`);
  else facts.push(`The newest accepted report says ${item.variable_name} for ${item.name} is ${item.value}. It was observed ${when(item.observed_end)}, which is ${agoText(item.age_seconds)} ago, and came from ${item.source}.`);
  if (item.limit_seconds) {
    const basis = { product_rule: 'a product rule', expert_assumption: 'an expert assumption', calibrated_estimate: 'an estimate calibrated on past events' }[item.threshold_basis] ?? 'a rule';
    facts.push(`${item.variable_name} reports are treated as stale after ${agoText(item.limit_seconds)}. This limit is ${basis}, not a measured fact about this place.`);
  }
  if (item.state === 'stale') facts.push(`The newest report is past that limit, so it is shown as stale. No newer accepted report has arrived.`);
  if (item.state === 'fresh' && item.stale_at) facts.push(`It will pass that limit at ${when(item.stale_at)} unless a newer report arrives.`);
  if (item.newer_unreviewed) facts.push(`A newer report says ${item.newer_unreviewed.value} (${when(item.newer_unreviewed.observed_end)}) but it is ${reviewWord(item.newer_unreviewed.review_state)}, so it is not shown as the current value.`);
  if (item.conflict) {
    const vals = item.conflict.values.map(x => `${x.value} (${when(x.observed_end)}, ${x.source}, ${reviewWord(x.review_state)})`).join(' versus ');
    facts.push(`Sources ${item.conflict.kind === 'disagreement' ? 'disagree' : 'differ over time'}: ${vals}.`);
  }
  facts.push(item.verified_origins > 0 ? `${item.verified_origins} independently verified origin${item.verified_origins === 1 ? '' : 's'} stand behind the current report.` : 'The current report has no independently verified origin.');
  const recent = rows.slice(0, 4).map(e => `${displayValue(v, e.value_num, e.value_text)} (${when(e.observed_end)}, ${e.source}, ${reviewWord(e.review_state)})`);
  if (recent.length > 1) facts.push(`Recent reports, newest first: ${recent.join('; ')}.`);
  return facts;
}

// Template text: the facts joined, with the same [n] markers the model is asked to produce.
export const factsTemplate = facts => facts.map((f, i) => `${f} [${i + 1}]`).join(' ');

export function briefFacts({ items, changes, silent, places, tz, nowMs, sinceMs }) {
  const mine = new Set(places);
  const facts = [];
  const myChanges = changes.filter(c => mine.has(c.entity_key));
  if (sinceMs) facts.push(myChanges.length ? `Since ${fmtWhen(sinceMs, tz, nowMs)}, ${myChanges.length} of your places changed.` : `Since ${fmtWhen(sinceMs, tz, nowMs)}, nothing changed at your places.`);
  for (const c of myChanges.slice(0, 5)) facts.push(c.text);
  for (const s of silent.filter(x => mine.has(x.entity_key)).slice(0, 3)) facts.push(s.text);
  const stale = items.filter(i => mine.has(i.entity_key) && i.state === 'stale').slice(0, 3);
  for (const i of stale) facts.push(`${i.name}: ${i.variable_name} ${i.value} is ${agoText(i.age_seconds)} old and past its freshness limit.`);
  const fresh = items.filter(i => mine.has(i.entity_key) && i.state === 'fresh').slice(0, 4);
  for (const i of fresh) facts.push(`${i.name}: ${i.variable_name} ${i.value}, reported ${fmtWhen(Date.parse(i.observed_end), tz, nowMs)}.`);
  if (!facts.length) facts.push('There is no recent information about the places you follow.');
  return facts;
}
