// The live run, as a stream of events from the pipeline server (pipeline/signal_pipeline/server.py), folded into one state the page
// draws. A recorded run is turned into the same events (replayTrace), so a replay and a live run look and move the same way.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { RunTrace, StageId, TraceItem } from './types';

export const STAGE_ORDER: StageId[] = ['receive', 'judge', 'preprocess', 'understand', 'validate', 'ledger', 'compare', 'forecast', 'freshness', 'report'];

export interface GeminiCall {
  purpose: string; item: string; model: string; cached: boolean; latency_ms: number;
  input_tokens: number | null; output_tokens: number | null; thinking_tokens: number | null; prompt_preview?: string | null; response_preview?: string | null;
}

export interface JudgeInfo { kind: string; confidence: number; by: string; reasons: string[]; plan: string[]; needs: string[] }

export type PipelineEvent =
  | { type: 'run'; status: 'started' | 'done' | 'failed'; options?: RunOptions; error?: string; ms?: number; t_ms: number; seq: number }
  | { type: 'notice'; text: string; t_ms: number; seq: number }
  | { type: 'stage'; stage: StageId; status: 'running' | 'done' | 'dry'; ms?: number; items?: { name: string; source: string; bytes: number; sha256: string; received_at: string }[]; stored?: Record<string, Record<string, number>>; t_ms: number; seq: number }
  | { type: 'item'; name: string; step: 'judged'; ms: number; judge: JudgeInfo; t_ms: number; seq: number }
  | { type: 'item'; name: string; step: 'read'; ms: number; modality: string; proposed: number; transcript: TraceItem['transcript']; t_ms: number; seq: number }
  | { type: 'item'; name: string; step: 'validated'; ms: number; item: TraceItem; t_ms: number; seq: number }
  | { type: 'gemini'; call: GeminiCall; t_ms: number; seq: number }
  | { type: 'model'; phase: 'load' | 'feed' | 'decide'; status: 'running' | 'done'; ms?: number; warm?: boolean; claims?: number; preview?: number; fed?: number; entities?: number;
      skipped?: Record<string, number>; label?: string; cutoff?: string; t_ms: number; seq: number }
  | { type: 'trace'; trace: RunTrace; t_ms: number; seq: number };

export interface RunOptions { incident: string; llm: boolean; model: boolean; commit: boolean; label?: string; inputs: string[]; notices?: string[] }

export type StageStatus = 'waiting' | 'running' | 'done' | 'dry' | 'skipped';

export interface ItemState {
  name: string; source: string; bytes: number;
  step: 'received' | 'judged' | 'read' | 'validated';
  judge?: JudgeInfo; modality?: string; proposed?: number; transcript?: TraceItem['transcript']; final?: TraceItem;
}

export interface LogLine { t_ms: number; kind: 'stage' | 'item' | 'gemini' | 'model' | 'notice' | 'run' | 'error'; stage?: StageId; text: string; detail?: string; call?: GeminiCall }

export interface LiveState {
  phase: 'idle' | 'starting' | 'running' | 'done' | 'failed';
  mode: 'live' | 'replay' | null;
  options: RunOptions | null;
  stages: Record<StageId, { status: StageStatus; ms: number | null }>;
  items: ItemState[];
  gemini: GeminiCall[];
  model: { load?: { status: string; ms?: number; warm?: boolean }; feed?: { status: string; ms?: number; claims?: number; fed?: number }; decide?: { status: string; ms?: number; entities?: number } };
  log: LogLine[];
  notices: string[];
  trace: RunTrace | null;
  error: string | null;
  elapsed: number;
}

const freshStages = (): LiveState['stages'] => Object.fromEntries(STAGE_ORDER.map(s => [s, { status: 'waiting' as StageStatus, ms: null }])) as LiveState['stages'];

export const initialLive: LiveState = { phase: 'idle', mode: null, options: null, stages: freshStages(), items: [], gemini: [], model: {}, log: [], notices: [], trace: null, error: null, elapsed: 0 };

const KIND_WORD: Record<string, string> = {
  spreadsheet: 'a spreadsheet', numeric_stream: 'a series of readings', structured_json: 'structured data', text_report: 'a text report', news_feed: 'a news feed',
  pdf_report: 'a PDF report', audio: 'a voice note', unknown: 'something it does not recognise'
};
const PURPOSE_WORD: Record<string, string> = { judge: 'judge an unclear input', map_columns: 'map table columns', extract_claims: 'pull claims out as exact quotes', speech_to_text: 'transcribe the recording' };

function setStage(state: LiveState, id: StageId, status: StageStatus, ms?: number | null): LiveState['stages'] {
  return { ...state.stages, [id]: { status, ms: ms ?? state.stages[id].ms } };
}

function line(state: LiveState, entry: LogLine): LogLine[] {
  return [...state.log, entry].slice(-400);
}

type Action = { type: 'reset' } | { type: 'starting'; mode: 'live' | 'replay' } | { type: 'event'; event: PipelineEvent } | { type: 'error'; error: string };

export function reduce(state: LiveState, action: Action): LiveState {
  if (action.type === 'reset') return initialLive;
  if (action.type === 'starting') return { ...initialLive, phase: 'starting', mode: action.mode };
  if (action.type === 'error') return { ...state, phase: 'failed', error: action.error, log: line(state, { t_ms: state.elapsed, kind: 'error', text: action.error }) };
  const e = action.event;
  const s: LiveState = { ...state, elapsed: Math.max(state.elapsed, e.t_ms ?? 0) };
  switch (e.type) {
    case 'run':
      if (e.status === 'started') return { ...s, phase: 'running', options: e.options ?? null, log: line(s, { t_ms: e.t_ms, kind: 'run', text: `Run started: ${e.options?.inputs.length ?? 0} input(s) for ${e.options?.incident ?? 'the incident'}${e.options?.llm ? ', Gemini on' : ', rules only'}${e.options?.model ? ', model on' : ''}${e.options?.commit ? ', writing to the database' : ', dry run'}.` }) };
      if (e.status === 'failed') return { ...s, phase: 'failed', error: e.error ?? 'The run failed.', log: line(s, { t_ms: e.t_ms, kind: 'error', text: e.error ?? 'The run failed.' }) };
      return { ...s, phase: 'done', stages: setStage(s, 'report', 'done'), log: line(s, { t_ms: e.t_ms, kind: 'run', text: 'Run finished.' }) };
    case 'notice':
      return { ...s, notices: [...s.notices, e.text], log: line(s, { t_ms: e.t_ms, kind: 'notice', text: e.text }) };
    case 'stage': {
      let next: LiveState = { ...s, stages: setStage(s, e.stage, e.status === 'running' ? 'running' : e.status === 'dry' ? 'dry' : 'done', e.ms) };
      if (e.stage === 'receive' && e.items) {
        next = { ...next, items: e.items.map(i => ({ name: i.name, source: i.source, bytes: i.bytes, step: 'received' })),
          log: line(next, { t_ms: e.t_ms, kind: 'stage', stage: 'receive', text: `Received ${e.items.length} input(s). Each is kept byte for byte and fingerprinted.`, detail: e.items.map(i => `${i.name} · ${i.sha256.slice(0, 8)}`).join('\n') }) };
      }
      if (e.stage === 'validate') next = { ...next, stages: { ...next.stages, judge: { ...next.stages.judge, status: 'done' }, preprocess: { ...next.stages.preprocess, status: 'done' },
        understand: { ...next.stages.understand, status: s.gemini.length ? 'done' : 'skipped' } } };
      if (e.stage === 'ledger' && e.status === 'dry') next = { ...next, log: line(next, { t_ms: e.t_ms, kind: 'stage', stage: 'ledger', text: 'Ledger: dry run, nothing written. The accepted claims are exactly what would be stored.' }) };
      if (e.stage === 'ledger' && e.status === 'done') {
        const stored = Object.values(e.stored ?? {}).reduce((a, v) => a + Number(v.claims ?? 0), 0);
        next = { ...next, log: line(next, { t_ms: e.t_ms, kind: 'stage', stage: 'ledger', text: `Ledger: ${stored} claim(s) written as unreviewed evidence. They now wait in the review queue.` }) };
      }
      if (e.stage === 'compare' && e.status === 'running') next = { ...next, stages: { ...next.stages, forecast: { ...next.stages.forecast, status: 'running' }, freshness: { ...next.stages.freshness, status: 'running' } } };
      return next;
    }
    case 'item': {
      const items = s.items.map(i => {
        if (i.name !== e.name) return i;
        if (e.step === 'judged') return { ...i, step: 'judged' as const, judge: e.judge };
        if (e.step === 'read') return { ...i, step: 'read' as const, modality: e.modality, proposed: e.proposed, transcript: e.transcript };
        return { ...i, step: 'validated' as const, final: e.item };
      });
      let text = '', stage: StageId = 'judge', detail: string | undefined;
      if (e.step === 'judged') {
        text = `Judge: ${e.name} is ${KIND_WORD[e.judge.kind] ?? e.judge.kind} (${Math.round(e.judge.confidence * 100)}% sure, decided by ${e.judge.by === 'llm' ? 'Gemini' : 'rules'}).`;
        detail = [...e.judge.reasons.map(r => `why: ${r}`), ...e.judge.plan.map((p, i) => `${i + 1}. ${p}`)].join('\n');
      } else if (e.step === 'read') {
        stage = 'preprocess';
        text = `Read ${e.name}${e.modality === 'speech' ? ' (speech)' : ''}: ${e.proposed} candidate claim(s) found in ${e.ms < 1000 ? `${e.ms} ms` : `${(e.ms / 1000).toFixed(1)} s`}.`;
      } else {
        stage = 'validate';
        const acc = e.item.claims.filter(c => c.assertion === 'observation').length, unv = e.item.claims.length - acc, rej = e.item.rejections.length;
        text = `Validate ${e.name}: ${acc} accepted, ${unv} kept as unverified wording, ${rej} could not be used.`;
        detail = e.item.rejections.slice(0, 6).map(r => `✗ ${r.reason.replaceAll('_', ' ')}: “${r.excerpt.slice(0, 90)}”${r.suggestions.length ? ` (did you mean ${r.suggestions.join(', ')}?)` : ''}`).join('\n') || undefined;
      }
      const stages = e.step === 'judged' ? setStage(s, 'judge', 'running') : e.step === 'read' ? { ...setStage(s, 'judge', 'done'), preprocess: { ...s.stages.preprocess, status: 'running' as StageStatus } } : { ...s.stages, validate: { ...s.stages.validate, status: 'running' as StageStatus } };
      return { ...s, items, stages, log: line(s, { t_ms: e.t_ms, kind: 'item', stage, text, detail }) };
    }
    case 'gemini':
      return { ...s, gemini: [...s.gemini, e.call], stages: setStage(s, 'understand', 'running'),
        log: line(s, { t_ms: e.t_ms, kind: 'gemini', stage: 'understand', call: e.call,
          text: `Gemini (${e.call.model}) asked to ${PURPOSE_WORD[e.call.purpose] ?? e.call.purpose} for ${e.call.item}${e.call.cached ? ': answer reused from cache' : `: ${(e.call.latency_ms / 1000).toFixed(1)} s, ${(e.call.input_tokens ?? 0).toLocaleString()} tokens in, ${(e.call.output_tokens ?? 0).toLocaleString()} out`}.` }) };
    case 'model': {
      const model = { ...s.model, [e.phase]: { status: e.status, ms: e.ms, warm: e.warm, claims: e.claims, fed: e.fed, entities: e.entities } };
      let text = '';
      let stage: StageId = 'forecast';
      if (e.phase === 'load') text = e.status === 'running' ? (e.warm ? 'Model: Chronos-2 and the 3 freshness networks are already loaded.' : 'Model: loading Chronos-2 and the 3 freshness networks (about a minute the first time)...') : `Model ready (${e.label ?? 'Chronos-2'}).`;
      if (e.phase === 'feed') { stage = 'compare'; text = e.status === 'running' ? `Model: replaying ${e.claims} claim(s) into its journal in the order we learned them (no peeking ahead)...` : `Model: journal rebuilt from ${e.fed} claim(s) in ${((e.ms ?? 0) / 1000).toFixed(1)} s; reports compared for conflicts, copies and time differences.`; }
      if (e.phase === 'decide') { stage = 'freshness'; text = e.status === 'running' ? `Model: Chronos-2 forecasting and the networks scoring ${e.entities} place(s)...` : `Model: decided ${e.entities} place(s) in ${((e.ms ?? 0) / 1000).toFixed(1)} s.`; }
      let stages = s.stages;
      if (e.phase === 'feed' && e.status === 'done') stages = { ...stages, compare: { status: 'done', ms: e.ms ?? null } };
      if (e.phase === 'decide' && e.status === 'done') stages = { ...stages, forecast: { status: 'done', ms: e.ms ?? null }, freshness: { status: 'done', ms: e.ms ?? null } };
      return { ...s, model, stages, log: line(s, { t_ms: e.t_ms, kind: 'model', stage, text, detail: e.skipped && Object.keys(e.skipped).length ? Object.entries(e.skipped).map(([k, v]) => `not sent: ${v} × ${k.replaceAll('_', ' ')}`).join('\n') : undefined }) };
    }
    case 'trace': {
      const t = e.trace;
      const stages = { ...s.stages };
      for (const st of t.stages) stages[st.id] = { status: st.status === 'skipped' ? 'skipped' : st.status === 'dry' ? 'dry' : 'done', ms: st.ms || stages[st.id].ms };
      const items = s.items.length ? s.items.map(i => ({ ...i, step: 'validated' as const, final: t.items.find(x => x.name === i.name) ?? i.final }))
        : t.items.map(i => ({ name: i.name, source: i.source, bytes: i.bytes, step: 'validated' as const, judge: i.judge, final: i }));
      return { ...s, trace: t, stages, items };
    }
  }
}

// ---- turning a recorded trace into the events a live run would have sent ---------------------------------------------------
export function replayTrace(trace: RunTrace): PipelineEvent[] {
  const out: PipelineEvent[] = [];
  let t = 0, seq = 0;
  const push = (e: Record<string, unknown>, dt = 0) => { t += dt; out.push({ ...e, t_ms: t, seq: seq++ } as unknown as PipelineEvent); };
  push({ type: 'run', status: 'started', options: { incident: trace.run.incident_name, llm: trace.models.gemini.calls + trace.models.gemini.cached > 0, model: trace.model.status.startsWith('candidate'), commit: trace.run.mode === 'committed', inputs: trace.items.map(i => i.name) } });
  push({ type: 'stage', stage: 'receive', status: 'done', items: trace.items.map(i => ({ name: i.name, source: i.source, bytes: i.bytes, sha256: i.sha256, received_at: i.received_at })) }, 300);
  for (const item of trace.items) {
    push({ type: 'item', name: item.name, step: 'judged', ms: item.timings.judge_ms ?? 0, judge: item.judge }, 500);
    for (const call of item.llm_calls) push({ type: 'gemini', call: { ...call, item: item.name } }, Math.min(1800, Math.max(500, call.latency_ms / 8)));
    push({ type: 'item', name: item.name, step: 'read', ms: item.timings.read_ms ?? 0, modality: item.modality, proposed: item.claims.length + item.rejections.length, transcript: item.transcript }, 400);
    push({ type: 'item', name: item.name, step: 'validated', ms: item.timings.validate_ms ?? 0, item }, 400);
  }
  push({ type: 'stage', stage: 'validate', status: 'done' }, 200);
  push({ type: 'stage', stage: 'ledger', status: trace.run.mode === 'committed' ? 'done' : 'dry' }, 400);
  if (trace.model.status.startsWith('candidate')) {
    push({ type: 'stage', stage: 'compare', status: 'running' }, 200);
    push({ type: 'model', phase: 'load', status: 'done', warm: true, ms: trace.models.chronos.load_ms ?? 0, label: trace.models.chronos.provider ?? 'Chronos-2' }, 400);
    push({ type: 'model', phase: 'feed', status: 'done', fed: trace.model.table.length, ms: 0 }, 900);
    push({ type: 'model', phase: 'decide', status: 'done', entities: new Set(trace.model.table.map(r => r.place)).size, ms: trace.models.chronos.decide_ms ?? 0 }, 1200);
  }
  push({ type: 'trace', trace }, 300);
  push({ type: 'run', status: 'done' }, 100);
  return out;
}

// ---- the hook ------------------------------------------------------------------------------------------------------------
export interface StartBody { incident: string; samples: string[]; uploads: { name: string; data: string }[]; text?: string; llm: boolean; model: boolean; commit: boolean; replay_live?: boolean }

export function useLiveRun() {
  const [state, dispatch] = useReducer(reduce, initialLive);
  const source = useRef<EventSource | null>(null);
  const timers = useRef<number[]>([]);

  const stop = useCallback(() => {
    source.current?.close(); source.current = null;
    timers.current.forEach(id => window.clearTimeout(id)); timers.current = [];
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async (body: StartBody) => {
    stop();
    dispatch({ type: 'starting', mode: 'live' });
    let id: string;
    try {
      const response = await fetch('/api/pipeline/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(answer.detail ?? answer.error ?? `The pipeline answered ${response.status}.`);
      id = answer.id;
    } catch (error) {
      dispatch({ type: 'error', error: (error as Error).message });
      return;
    }
    const es = new EventSource(`/api/pipeline/runs/${id}/events`);
    source.current = es;
    es.addEventListener('pipeline', message => dispatch({ type: 'event', event: JSON.parse((message as MessageEvent).data) as PipelineEvent }));
    es.addEventListener('end', () => { es.close(); source.current = null; });
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) source.current = null; };
  }, [stop]);

  const replay = useCallback((trace: RunTrace, speed = 1) => {
    stop();
    dispatch({ type: 'starting', mode: 'replay' });
    for (const event of replayTrace(trace)) timers.current.push(window.setTimeout(() => dispatch({ type: 'event', event }), event.t_ms / speed));
  }, [stop]);

  const reset = useCallback(() => { stop(); dispatch({ type: 'reset' }); }, [stop]);
  return { state, start, replay, reset };
}
