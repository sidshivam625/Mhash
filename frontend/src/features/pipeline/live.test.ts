import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initialLive, reduce, replayTrace, STAGE_ORDER } from './live';
import type { RunTrace } from './types';

const trace = JSON.parse(readFileSync(resolve(process.cwd(), 'public/pipeline-runs/run-20261015T204647Z.json'), 'utf8')) as RunTrace;

const fold = (events: ReturnType<typeof replayTrace>) => events.reduce((state, event) => reduce(state, { type: 'event', event }), reduce(initialLive, { type: 'starting', mode: 'replay' }));

describe('a recorded run replayed as live events', () => {
  const events = replayTrace(trace);

  it('arrives in time order, with every input judged, read and checked', () => {
    expect(events.map(e => e.t_ms)).toEqual([...events.map(e => e.t_ms)].sort((a, b) => a - b));
    for (const item of trace.items) {
      const steps = events.filter(e => e.type === 'item' && e.name === item.name).map(e => (e as { step: string }).step);
      expect(steps).toEqual(['judged', 'read', 'validated']);
    }
  });

  it('ends with every stage settled, every input done and the trace in hand', () => {
    const state = fold(events);
    expect(state.phase).toBe('done');
    expect(state.trace).toBe(trace);
    expect(state.items.every(i => i.step === 'validated' && i.final)).toBe(true);
    for (const id of STAGE_ORDER) expect(['done', 'dry', 'skipped']).toContain(state.stages[id].status);
    expect(state.gemini.length).toBe(trace.items.reduce((n, i) => n + i.llm_calls.length, 0));
  });

  it('says what each worker did, in words', () => {
    const text = fold(events).log.map(l => l.text).join('\n');
    expect(text).toMatch(/Judge: .* is a voice note/);
    expect(text).toMatch(/Gemini \(.*\) asked to transcribe the recording/);
    expect(text).toMatch(/Ledger: dry run, nothing written/);
  });
});

describe('a live run that fails', () => {
  it('keeps what happened and shows the reason', () => {
    let state = reduce(initialLive, { type: 'starting', mode: 'live' });
    state = reduce(state, { type: 'event', event: { type: 'run', status: 'started', t_ms: 0, seq: 0, options: { incident: 'x', llm: false, model: false, commit: false, inputs: ['a'] } } });
    state = reduce(state, { type: 'event', event: { type: 'run', status: 'failed', error: 'No incident "x".', t_ms: 10, seq: 1 } });
    expect(state.phase).toBe('failed');
    expect(state.error).toBe('No incident "x".');
    expect(state.log.at(-1)?.kind).toBe('error');
  });
});
