// Output checks for model-written text. A model may only rephrase facts we computed; these checks reject
// anything that adds reassurance, advice or numbers we did not supply. On rejection the caller falls back
// to fixed wording. They run on English text, which is why model output is produced in English and only
// then translated.
const FORBIDDEN = [
  [/\b(safe|safely|all[- ]clear|no danger|risk[- ]free|guaranteed)\b/i, 'reassurance'],
  [/\bit (is|'s) (fine|okay|ok) to\b/i, 'reassurance'],
  [/\b(you|people|residents) (should|must|need to|ought to)\b/i, 'advice'],
  [/\b(evacuate|evacuation) (now|immediately)\b/i, 'evacuation advice'],
  [/\b(stay|remain) (home|indoors|put)\b/i, 'advice'],
  [/\b(don't|do not) (worry|panic)\b/i, 'reassurance']
];
export function wordingViolations(text) {
  return FORBIDDEN.filter(([re]) => re.test(text)).map(([, why]) => why);
}
const numbers = s => new Set((String(s).match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => n.replace(',', '.')));
// Every number in the output must already appear in the supplied facts.
export function unknownNumbers(output, facts) {
  const allowed = numbers(Array.isArray(facts) ? facts.join(' ') : facts);
  return [...numbers(output)].filter(n => !allowed.has(n));
}
export function citedIds(text, pattern = /\[(\d+)\]/g) {
  return [...String(text).matchAll(pattern)].map(m => m[1]);
}
// Validates model-written English against its facts. Returns { ok, problems }.
export function validateGrounded(text, facts, { maxChars = 1500 } = {}) {
  const problems = [];
  if (typeof text !== 'string' || !text.trim()) problems.push('empty');
  else {
    if (text.length > maxChars) problems.push('too long');
    for (const v of wordingViolations(text)) problems.push(`wording: ${v}`);
    const unknown = unknownNumbers(text, facts);
    if (unknown.length) problems.push(`numbers not in the evidence: ${unknown.slice(0, 5).join(', ')}`);
    if (/<[a-z!/][^>]*>/i.test(text)) problems.push('markup');
  }
  return { ok: problems.length === 0, problems };
}
