// Google provider: Gemini on Vertex AI (Application Default Credentials) or the Gemini Developer API (API key),
// through the official @google/genai SDK. Same shape as KSP's vertex_ai_client: one memoized client, retry only
// on transient failures, and a typed AiUnavailableError so callers can fall back to deterministic output.
import { GoogleGenAI, Modality } from '@google/genai';
import { AiUnavailableError } from './budget.js';

const TRANSIENT_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
export const isTransient = e => {
  const status = e?.status ?? e?.code;
  if (typeof status === 'number') return status >= 500 || status === 429;
  return TRANSIENT_CODES.has(e?.code) || e?.name === 'AbortError' || /timeout|timed out/i.test(String(e?.message ?? ''));
};
export async function withRetry(fn, { tries = 3, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; if (!isTransient(e) || i === tries - 1) break; await sleep(400 * 2 ** i); }
  }
  // Never surface SDK details (they can contain request context). Log the code, throw our typed error.
  console.error('AI call failed:', last?.status ?? last?.code ?? last?.name);
  throw new AiUnavailableError('provider');
}

function makeClient(cfg, location = cfg.ai.location) {
  return cfg.ai.provider === 'vertex'
    ? new GoogleGenAI({ vertexai: true, project: cfg.ai.project, location })
    : new GoogleGenAI({ apiKey: cfg.ai.apiKey });
}

const rateOf = mime => Number(/rate=(\d+)/.exec(mime ?? '')?.[1]) || 24000;
// The SDK delivers audio as base64; accept raw bytes too.
const toBuffer = data => (typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.from(data));

export function normalizeLiveMessage(msg, emit) {
  const sc = msg.serverContent;
  for (const part of sc?.modelTurn?.parts ?? []) {
    const d = part.inlineData;
    if (d?.data && (!d.mimeType || /audio/i.test(d.mimeType))) emit({ type: 'audio', data: toBuffer(d.data), sampleRate: rateOf(d.mimeType) });
  }
  if (sc?.inputTranscription?.text) emit({ type: 'transcript', role: 'user', text: sc.inputTranscription.text });
  if (sc?.outputTranscription?.text) emit({ type: 'transcript', role: 'assistant', text: sc.outputTranscription.text });
  if (msg.toolCall?.functionCalls?.length) emit({ type: 'toolCall', calls: msg.toolCall.functionCalls.map(f => ({ id: f.id, name: f.name, args: f.args ?? {} })) });
  if (sc?.interrupted) emit({ type: 'interrupted' });
  if (sc?.turnComplete) emit({ type: 'turnComplete' });
  if (msg.goAway) emit({ type: 'goAway' });
}

export function createGoogleProvider(cfg, { client = makeClient(cfg), liveClient, sleep } = {}) {
  // Voice may live in a different location than text; reuse the text client when they are the same (or in tests).
  let live = liveClient ?? (cfg.ai.liveLocation === cfg.ai.location ? client : null);
  const retry = fn => withRetry(fn, { sleep });
  const declarations = tools => [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }];

  async function generate({ model, system, contents, schema, tools }) {
    const config = { systemInstruction: system, temperature: 0, maxOutputTokens: cfg.ai.limits.maxOutputTokens, httpOptions: { timeout: cfg.ai.limits.timeoutMs } };
    if (schema) { config.responseMimeType = 'application/json'; config.responseJsonSchema = schema; }
    if (tools) { config.tools = declarations(tools); config.automaticFunctionCalling = { disable: true }; }
    if (cfg.ai.thinkingLevel) config.thinkingConfig = { thinkingLevel: cfg.ai.thinkingLevel.toUpperCase() };
    const started = Date.now();
    const res = await retry(() => client.models.generateContent({ model, contents, config }));
    return { res, latency_ms: Date.now() - started };
  }
  const usageOf = res => ({ input_tokens: res.usageMetadata?.promptTokenCount ?? null, output_tokens: res.usageMetadata?.candidatesTokenCount ?? null });
  // An image (screenshot) travels inline; it is never stored by us.
  const user = (text, image) => [{ role: 'user', parts: [{ text }, ...(image ? [{ inlineData: { mimeType: image.mime, data: image.data } }] : [])] }];

  return {
    name: cfg.ai.provider,
    async json({ model, system, prompt, schema, image }) {
      const { res, latency_ms } = await generate({ model, system, contents: user(prompt, image), schema });
      let value;
      try { value = JSON.parse(res.text ?? ''); } catch { throw new AiUnavailableError('bad_output', 'The AI returned something unreadable.'); }
      return { value, latency_ms, ...usageOf(res) };
    },
    async text({ model, system, prompt }) {
      const { res, latency_ms } = await generate({ model, system, contents: user(prompt) });
      return { value: res.text ?? '', latency_ms, ...usageOf(res) };
    },
    async embed({ model, text, taskType }) {
      const started=Date.now();
      const res=await retry(() => client.models.embedContent({
        model,contents:text,
        config:{taskType,outputDimensionality:cfg.ai.embeddingDimensions,httpOptions:{timeout:cfg.ai.limits.timeoutMs}}
      }));
      const value=res.embeddings?.[0]?.values;
      if (!Array.isArray(value) || value.length!==cfg.ai.embeddingDimensions || value.some(v=>!Number.isFinite(v)))
        throw new AiUnavailableError('bad_output','The embedding response was unusable.');
      return {value,latency_ms:Date.now()-started,input_tokens:null,output_tokens:null};
    },
    // Function calling loop. `execute` runs OUR read-only tools; the model never reaches data any other way.
    async tools({ model, system, prompt, tools, execute, maxRounds = 4 }) {
      const contents = user(prompt), calls = [];
      let latency = 0, input = 0, output = 0;
      for (let round = 0; round <= maxRounds; round++) {
        const { res, latency_ms } = await generate({ model, system, contents, tools: round < maxRounds ? tools : undefined });
        latency += latency_ms; input += res.usageMetadata?.promptTokenCount ?? 0; output += res.usageMetadata?.candidatesTokenCount ?? 0;
        const fcs = res.functionCalls ?? [];
        if (!fcs.length) return { value: res.text ?? '', calls, latency_ms: latency, input_tokens: input, output_tokens: output };
        contents.push(res.candidates[0].content);   // echo the model turn as-is (keeps any thought signatures)
        const parts = [];
        for (const fc of fcs) {
          let result;
          try { result = await execute(fc.name, fc.args ?? {}); } catch (e) { result = { error: String(e.message ?? e).slice(0, 200) }; }
          calls.push({ name: fc.name, args: fc.args ?? {}, result });
          parts.push({ functionResponse: { id: fc.id, name: fc.name, response: { result } } });
        }
        contents.push({ role: 'user', parts });
      }
      return { value: '', calls, latency_ms: latency, input_tokens: input, output_tokens: output };
    },
    // Real-time voice (same relay shape as KSP's /chat/voice/live). Events are normalized so the bridge and
    // its tests never touch SDK types.
    live: {
      async connect({ model, system, tools, onEvent }) {
        const config = {
          responseModalities: [Modality.AUDIO], systemInstruction: system,
          inputAudioTranscription: {}, outputAudioTranscription: {}
        };
        if (tools?.length) config.tools = declarations(tools);
        live ??= makeClient(cfg, cfg.ai.liveLocation);
        const session = await retry(() => live.live.connect({
          model, config,
          callbacks: {
            onopen() {},
            onmessage: msg => normalizeLiveMessage(msg, onEvent),
            onerror: () => onEvent({ type: 'error' }),
            onclose: () => onEvent({ type: 'closed' })
          }
        }));
        return {
          sendAudio: buf => session.sendRealtimeInput({ audio: { data: Buffer.from(buf).toString('base64'), mimeType: 'audio/pcm;rate=16000' } }),
          sendToolResponses: list => session.sendToolResponse({ functionResponses: list.map(r => ({ id: r.id, name: r.name, response: { result: r.result } })) }),
          close: () => { try { session.close(); } catch { /* already closed */ } }
        };
      }
    }
  };
}
