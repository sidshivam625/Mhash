// Voice for askInMyLanguage: a WebSocket bridge between the browser microphone and a Gemini Live session, the same
// relay pattern as KSP's /chat/voice/live ported to Node.
//   browser -> server : binary PCM16 mono 16 kHz frames; optional JSON {"type":"stop"}
//   server -> browser : binary PCM16 mono 24 kHz audio; JSON control frames:
//       ready | transcript | tool | turn | interrupted | flag | error | closed
// The model reaches data only through the selected public or staff read-only tools, executed on the server. Spoken
// answers cannot be checked before they are heard, so the transcript is checked after each turn and a bad answer is
// flagged to the listener; the facts the tools returned are always shown beside the voice.
import { WebSocketServer } from 'ws';
import { wordingViolations } from '../ai/guard.js';
import { TOOLS, liveSystem } from './ask.js';
import { staffLiveSystem, toolsForRole } from './staff-assistant.js';

const MAX_FRAME = 64 * 1024;
const text = (v, n = 80) => String(v ?? '').slice(0, n);

export function createLiveBridge({ features, staffAssistant = null, userOf = () => null, ai, cfg, getOrigin, clientIp, onUsage = () => {}, now = Date.now }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  const perIp = new Map(); let total = 0;
  const reject = (socket, status, message) => { socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };

  function handle(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    const staff = url.pathname === '/api/staff/live';
    if (url.pathname !== '/api/live' && !staff) return reject(socket, 404, 'Not Found');
    if (!features.features().voice) return reject(socket, 503, 'Service Unavailable');
    if (req.headers.origin !== getOrigin()) return reject(socket, 403, 'Forbidden');
    const key = url.searchParams.get('incident') ?? '', lang = url.searchParams.get('lang') ?? 'en';
    const entityKey = staff ? url.searchParams.get('entity') ?? '' : '';
    if (!/^[a-z0-9_.:-]{1,127}$/i.test(key) || !cfg.languages.includes(lang)) return reject(socket, 400, 'Bad Request');
    if (entityKey && !/^[a-z0-9_.:-]{1,127}$/i.test(entityKey)) return reject(socket, 400, 'Bad Request');
    const user = staff ? userOf(req) : null;
    if (staff && (!staffAssistant || !['analyst', 'responder'].includes(user?.role) || !user.incidents?.some(item => item === '*' || item === key)))
      return reject(socket, 403, 'Forbidden');
    const ip = clientIp(req);
    if (total >= cfg.live.maxTotal || (perIp.get(ip) ?? 0) >= cfg.live.maxPerIp) return reject(socket, 429, 'Too Many Requests');
    try { ai.budget.take(ip); } catch { return reject(socket, 429, 'Too Many Requests'); }
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1); total++;
    wss.handleUpgrade(req, socket, head, ws => session(ws, { key, lang, ip, staff, user, entityKey }));
  }

  async function session(ws, { key, lang, ip, staff, user, entityKey }) {
    const started = now();
    let live = null, closed = false, spoken = '', lastAudio = now(), timers = [];
    const send = obj => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
    const finish = (code = 1000, reason = '') => {
      if (closed) return; closed = true;
      timers.forEach(clearInterval); timers.forEach(clearTimeout);
      try { live?.close(); } catch { /* already closed */ }
      try { ws.close(code, reason.slice(0, 100)); } catch { /* already closed */ }
      perIp.set(ip, Math.max(0, (perIp.get(ip) ?? 1) - 1)); total = Math.max(0, total - 1);
      onUsage({ feature: staff ? 'staff_live' : 'live', provider: ai.provider, model: ai.live?.model ?? '', outcome: 'ok', latency_ms: now() - started, input_tokens: null, output_tokens: null });
    };
    async function runTools(calls) {
      const responses = [];
      for (const call of calls) {
        let result;
        try {
          const args = Object.fromEntries(Object.entries(call.args ?? {}).slice(0, 4).map(([k, v]) => [text(k, 20), typeof v === 'number' ? v : text(v)]));
          result = staff ? await staffAssistant.execute(call.name, args, { key, user }) : await features.askTool(key, call.name, args);
          send({ type: 'tool', name: call.name, args, lines: result.lines, ...(staff ? { widgets: result.widgets } : {}) });
        } catch { result = { found: false, lines: ['That information is not available right now.'] }; }
        responses.push({ id: call.id, name: call.name, result: staff ? { lines: result.lines } : result });
      }
      live?.sendToolResponses(responses);
    }
    const onEvent = e => {
      if (closed) return;
      switch (e.type) {
        case 'audio': if (ws.bufferedAmount < 2_000_000) ws.send(e.data); break;
        case 'transcript': send({ type: 'transcript', role: e.role, text: e.text }); if (e.role === 'assistant') spoken += e.text; break;
        case 'toolCall': runTools(e.calls).catch(() => send({ type: 'error', message: 'A lookup failed.' })); break;
        case 'interrupted': spoken = ''; send({ type: 'interrupted' }); break;
        case 'turnComplete': {
          const reasons = wordingViolations(spoken); spoken = '';
          if (reasons.length) send({ type: 'flag', reasons, message: 'That answer went beyond the evidence. Ignore it and read the facts shown.' });
          send({ type: 'turn' }); break;
        }
        case 'goAway': finish(1001, 'session ending'); break;
        case 'error': send({ type: 'error', message: 'The voice service had a problem.' }); finish(1011, 'upstream error'); break;
        case 'closed': finish(1000, 'upstream closed'); break;
      }
    };
    ws.on('message', (data, isBinary) => {
      if (closed) return;
      if (isBinary) { if (data.length <= MAX_FRAME) { lastAudio = now(); try { live?.sendAudio(data); } catch { finish(1011, 'upstream error'); } } return; }
      try { if (JSON.parse(data.toString()).type === 'stop') finish(1000, 'stopped'); } catch { /* ignore malformed control frames */ }
    });
    ws.on('close', () => finish());
    ws.on('error', () => finish(1011));
    timers.push(setTimeout(() => { send({ type: 'error', message: 'Time limit reached.' }); finish(1000, 'time limit'); }, cfg.live.maxSeconds * 1000));
    timers.push(setInterval(() => { if (now() - lastAudio > cfg.live.idleSeconds * 1000) { send({ type: 'error', message: 'No audio received.' }); finish(1000, 'idle'); } }, 5000));
    try {
      live = await ai.live.connect({ system: staff ? `${staffLiveSystem(user.role, lang)}${entityKey ? ` Selected place key: ${entityKey}.` : ''}` : liveSystem(lang),
        tools: staff ? toolsForRole(user.role) : TOOLS, onEvent });
      if (closed) { live.close(); return; }
      send({ type: 'ready', input_rate: 16000, output_rate: 24000, max_seconds: cfg.live.maxSeconds });
    } catch {
      send({ type: 'error', message: 'Voice is unavailable right now.' }); finish(1011, 'connect failed');
    }
  }

  return { handle, close: () => { for (const c of wss.clients) c.close(1001); wss.close(); } };
}
