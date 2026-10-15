// The one path by which model-written wording reaches the public:
//   facts (computed by us, numbered) -> model rephrases in English -> checks -> optional translation.
// If anything fails a check, or no model is connected, the fixed template text is used instead. The model never
// supplies a fact, a number, advice or reassurance; it only chooses words for facts it was given.
import { validateGrounded, citedIds } from '../ai/guard.js';

const SYSTEM = `You write short plain-language explanations for the public about disaster information.
Rules, all mandatory:
- Use ONLY the numbered facts provided. Do not add any fact, number, time, place or cause that is not in them.
- Cite the fact numbers you rely on in square brackets, like [2].
- Never say that anything is safe, fine, clear or all-clear. Never tell people what to do. Never predict.
- If facts show that evidence is old, disputed or missing, say so plainly.
- Write in English, at most 4 short sentences, no lists, no markdown.`;

export async function groundedText({ ai, cfg, ip, feature, task, facts, ask, template, lang = 'en', maxChars = 900 }) {
  const result = { text: template, mode: 'template', fallback_reason: null, language: 'en', translated: false, facts };
  if (cfg.ai.explainMode === 'template') result.fallback_reason = 'template mode';
  else if (!ai.external) result.fallback_reason = 'AI not connected';
  else {
    try {
      const numbered = facts.map((f, i) => `[${i + 1}] ${f}`).join('\n');
      const out = await ai.text({ task, feature, ip, system: SYSTEM, prompt: `${ask}\n\nFacts:\n${numbered}` });
      const text = out.value.trim();
      const check = validateGrounded(text, facts.map((f, i) => `${f} ${i + 1}`), { maxChars });
      const badCites = citedIds(text).filter(n => !(Number(n) >= 1 && Number(n) <= facts.length));
      if (!check.ok || badCites.length) result.fallback_reason = [...check.problems, ...(badCites.length ? ['cites a fact that does not exist'] : [])].join('; ');
      else if (!/\[\d+\]/.test(text)) result.fallback_reason = 'no citations';
      else { result.text = text; result.mode = 'ai'; }
    } catch (e) {
      result.fallback_reason = e.reason ?? 'AI unavailable';
    }
  }
  if (lang !== 'en') {
    try {
      const t = await ai.translate({ text: result.text, to: lang, ip });
      if (t.translated) { result.text = t.text; result.language = lang; result.translated = true; result.translation_model = t.model; }
    } catch { /* keep the English text; the caller reports translated:false */ }
  }
  return result;
}
