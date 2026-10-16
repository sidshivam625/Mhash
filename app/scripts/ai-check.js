// Checks the AI configuration end to end, one step at a time, and says which step failed.
//
//   npm run ai:check            configuration, then a small text call and a structured-output call
//   npm run ai:check -- --live  also opens (and immediately closes) a voice session
//
// With AI_PROVIDER=local this makes no network calls. It never prints keys or tokens, and never sends user content.
import { describe, loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';

const withLive = process.argv.includes('--live');
const cfg = loadConfig(process.env);
console.log('Configuration (no secrets):');
console.log(JSON.stringify(describe(cfg), null, 2));

if (cfg.ai.provider === 'local') {
  console.log('\nAI_PROVIDER=local: nothing to check. Features use fixed rules and English only.');
  console.log('To connect Gemini set AI_PROVIDER=vertex (or gemini_api) in .env. See docs/gcp-setup.md.');
  process.exit(0);
}

const ai = createAi(cfg);
let failed = false;

async function step(name, model, run) {
  const started = Date.now();
  try {
    const detail = await run();
    console.log(`  ok    ${name}  [${model}]  ${Date.now() - started} ms${detail ? `  ${detail}` : ''}`);
  } catch (error) {
    failed = true;
    console.log(`  FAIL  ${name}  [${model}]  ${error.reason ?? error.name}: ${error.message}`);
  }
}

console.log('\nCalls:');
await step('text generation', ai.modelFor('explain'), async () => {
  const out = await ai.text({ task: 'explain', feature: 'ai-check', ip: 'ai-check', system: 'Reply with one short word.', prompt: 'Say: ready' });
  return `reply: ${JSON.stringify(out.value.trim().slice(0, 40))}`;
});
await step('structured output', ai.modelFor('extract'), async () => {
  const out = await ai.json({
    task: 'extract', feature: 'ai-check', ip: 'ai-check', system: 'Return JSON only.', prompt: 'Return {"ok": true}.',
    schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } }
  });
  if (out.value.ok !== true) throw new Error('The model did not follow the schema.');
});
await step('translation (hi)', ai.modelFor('translate'), async () => {
  const out = await ai.translate({ text: 'The road is open.', to: 'hi', ip: 'ai-check' });
  if (!out.translated) throw new Error('No translation was produced.');
  return `reply: ${JSON.stringify(out.text.slice(0, 40))}`;
});

if (withLive) {
  await step('voice session', cfg.ai.models.live, async () => {
    if (!ai.live) throw new Error('This provider has no live support.');
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out after 15 s. This model may not be offered in GOOGLE_CLOUD_LOCATION_LIVE.')), 15000));
    const session = await Promise.race([ai.live.connect({ system: 'Reply briefly.', tools: [], onEvent: () => {} }), timeout]);
    session.close();
  });
} else {
  console.log('  skip  voice session (add --live to test it)');
}

console.log(failed ? '\nSome checks failed. See docs/gcp-setup.md, "Troubleshooting".' : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
