// The one AI entry point the features use. It picks the provider from config, routes each TASK to a model tier
// (change models in .env, never here), and enforces the budget. Provider 'local' makes no network calls at all:
// features check `ai.external` and fall back to deterministic rules.
import { Budget, AiUnavailableError } from './budget.js';
import { createGoogleProvider } from './google.js';

export { AiUnavailableError };

export function createAi(cfg, { provider, now = Date.now, onUsage = () => {} } = {}) {
  const external = cfg.ai.provider !== 'local';
  const impl = external ? (provider ?? createGoogleProvider(cfg)) : null;
  const budget = new Budget(cfg.ai.limits, now);
  const modelFor = task => cfg.ai.models[task] || cfg.ai.models[cfg.ai.taskTier[task] ?? 'main'];

  async function run(kind, task, ip, feature, call) {
    if (!external) throw new AiUnavailableError('local', 'AI is not connected in this deployment.');
    budget.take(ip);
    const model = modelFor(task);
    const started = Date.now();
    try {
      const out = await call(model);
      onUsage({ feature: feature ?? task, provider: impl.name, model, outcome: 'ok', latency_ms: out.latency_ms ?? Date.now() - started, input_tokens: out.input_tokens ?? null, output_tokens: out.output_tokens ?? null });
      return out;
    } catch (e) {
      onUsage({ feature: feature ?? task, provider: impl.name, model, outcome: e.reason ?? 'error', latency_ms: Date.now() - started, input_tokens: null, output_tokens: null });
      throw e;
    }
  }

  return {
    provider: cfg.ai.provider,
    external,
    // Public text, voice and screenshots only reach a model when the operator has explicitly allowed it.
    allowsUserContent: external && cfg.ai.sendUserContent,
    modelFor,
    budget,
    json: ({ task = 'extract', system, prompt, schema, image, ip, feature }) => run('json', task, ip, feature, model => impl.json({ model, system, prompt, schema, image })),
    text: ({ task = 'explain', system, prompt, ip, feature }) => run('text', task, ip, feature, model => impl.text({ model, system, prompt })),
    tools: ({ task = 'ask', system, prompt, tools, execute, ip, feature, maxRounds }) => run('tools', task, ip, feature, model => impl.tools({ model, system, prompt, tools, execute, maxRounds })),
    embed: ({ text, taskType = 'RETRIEVAL_DOCUMENT', ip = 'evidence-indexer', feature = 'evidence_embedding' }) =>
      run('embed', 'embedding', ip, feature, model => impl.embed({ model, text, taskType })),
    // Machine translation of text we already validated. Without a model the text is returned untranslated and
    // the caller is told so; it never pretends.
    async translate({ text, to, ip }) {
      if (!to || to === 'en' || !external) return { text, translated: false, model: null };
      const out = await run('text', 'translate', ip, 'translate', model => impl.text({
        model,
        system: 'You are a translator. Translate the user text into the requested language. Keep every number, time, place name and proper noun exactly. Do not add, remove or soften anything. Output only the translation.',
        prompt: `Target language code: ${to}\n\n<text>\n${text}\n</text>`
      }));
      return { text: out.value.trim(), translated: true, model: modelFor('translate') };
    },
    live: external && impl.live ? { model: cfg.ai.models.live, connect: opts => impl.live.connect({ model: cfg.ai.models.live, ...opts }) } : null
  };
}
