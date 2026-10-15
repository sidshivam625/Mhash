// The pipeline as a picture that moves: ten stages in four groups, each lit up as the run reaches it, and underneath a running log
// of what each worker (rules, the Gemini agent, Chronos-2, the freshness networks) did, in plain words, with the agent's prompt and
// answer one click away.
import { Check, ChevronRight, Loader2, Minus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DOER_LABEL, STAGE_INFO, type Doer } from './model';
import { STAGE_ORDER, type LiveState, type LogLine } from './live';
import type { StageId } from './types';

const GROUPS: { title: string; caption: string; stages: StageId[] }[] = [
  { title: 'Read and understand', caption: 'rules first, the Gemini agent where words need reading', stages: ['receive', 'judge', 'preprocess', 'understand', 'validate'] },
  { title: 'Store', caption: 'append-only, waits for a person', stages: ['ledger'] },
  { title: 'Judge with the model', caption: 'Chronos-2 + 3 freshness networks', stages: ['compare', 'forecast', 'freshness'] },
  { title: 'Explain', caption: 'what still needs a person', stages: ['report'] }
];

const LABEL: Record<StageId, string> = {
  receive: 'Receive', judge: 'Judge', preprocess: 'Prepare', understand: 'Understand', validate: 'Validate', ledger: 'Ledger',
  compare: 'Compare', forecast: 'Forecast', freshness: 'Freshness', report: 'Report'
};

function fmt(ms: number | null): string {
  if (ms === null || ms <= 0) return '';
  return ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
}

function StatusMark({ status }: { status: string }) {
  if (status === 'running') return <Loader2 size={14} className="pl-spin" aria-label="running" />;
  if (status === 'done' || status === 'dry') return <Check size={14} aria-label={status === 'dry' ? 'done, nothing written' : 'done'} />;
  if (status === 'skipped') return <Minus size={14} aria-label="not run" />;
  return <span className="pl-flow__dot" aria-label="waiting" />;
}

export function FlowRail({ state, selected, onSelect }: { state: LiveState; selected: StageId | null; onSelect: (id: StageId) => void }) {
  return (
    <div className="pl-flow" role="list" aria-label="Pipeline stages">
      {GROUPS.map((group, g) => (
        <div key={group.title} className="pl-flow__group" role="listitem">
          <div className="pl-flow__head"><strong>{group.title}</strong><span>{group.caption}</span></div>
          <ol className="pl-flow__stages">
            {group.stages.map(id => {
              const info = STAGE_INFO[id];
              const Icon = info.icon;
              const st = state.stages[id];
              const doer: Doer = id === 'understand' ? 'gemini' : id === 'forecast' ? 'chronos' : id === 'freshness' ? 'networks' : id === 'report' ? 'person' : 'rules';
              const n = STAGE_ORDER.indexOf(id) + 1;
              return (
                <li key={id} className="pl-flow__cell">
                  <button type="button" onClick={() => onSelect(id)} aria-pressed={selected === id}
                    className={`pl-node pl-node--${doer} is-${st.status}${selected === id ? ' is-selected' : ''}`}
                    title={info.what}>
                    <span className="pl-node__top"><span className="pl-node__num">{n}</span><StatusMark status={st.status} /></span>
                    <Icon size={20} aria-hidden className="pl-node__icon" />
                    <strong>{LABEL[id]}</strong>
                    <span className="pl-node__who">{DOER_LABEL[doer]}</span>
                    <span className="pl-node__ms">{st.status === 'skipped' ? 'not run' : st.status === 'dry' ? 'dry run' : fmt(st.ms)}</span>
                  </button>
                  {n < STAGE_ORDER.length && <span className={`pl-link${st.status === 'done' || st.status === 'dry' ? ' is-done' : st.status === 'running' ? ' is-running' : ''}`} aria-hidden />}
                </li>
              );
            })}
          </ol>
          {g < GROUPS.length - 1 && <ChevronRight size={18} className="pl-flow__arrow" aria-hidden />}
        </div>
      ))}
    </div>
  );
}

const KIND_DOER: Record<LogLine['kind'], string> = { stage: 'rules', item: 'rules', gemini: 'gemini', model: 'chronos', notice: 'person', run: 'rules', error: 'error' };

function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function pretty(text: string | null | undefined): string {
  if (!text) return '';
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

/** What every worker did, in order, as it happened. Gemini's lines open to show exactly what the agent was asked and what it said. */
export function ActivityLog({ log, running }: { log: LogLine[]; running: boolean }) {
  const end = useRef<HTMLLIElement | null>(null);
  const box = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;   // follow along, unless the reader scrolled up
  }, [log.length]);
  if (!log.length) return <p className="hint">Nothing yet. Start a run and every step appears here as it happens.</p>;
  return (
    <ol className="pl-log" ref={box} aria-live="polite" aria-label="What each part of the pipeline did">
      {log.map((entry, i) => (
        <li key={i} className={`pl-log__line pl-log__line--${entry.kind === 'item' && entry.stage === 'validate' ? 'rules' : KIND_DOER[entry.kind]}`}>
          <time>{clock(entry.t_ms)}</time>
          <span className="pl-log__who">{entry.kind === 'gemini' ? 'Gemini' : entry.kind === 'model' ? (entry.stage === 'freshness' ? 'Networks' : 'Chronos-2') : entry.kind === 'notice' ? 'Note' : entry.kind === 'error' ? 'Error' : 'Rules'}</span>
          <div className="pl-log__text">
            {entry.call || entry.detail ? (
              <details>
                <summary>{entry.text}</summary>
                {entry.detail && <pre className="pl-log__pre">{entry.detail}</pre>}
                {entry.call && <div className="pl-agent">
                  <div><span className="eyebrow">What the agent was asked</span><pre className="pl-log__pre">{entry.call.prompt_preview || '(not recorded for this run)'}</pre></div>
                  <div><span className="eyebrow">What it answered</span><pre className="pl-log__pre">{pretty(entry.call.response_preview) || '(not recorded for this run)'}</pre></div>
                  <p className="hint">The answer is a proposal. Our own checks decide which claims are accepted: the quote must really be in the source, and the place, unit and time must check out.</p>
                </div>}
              </details>
            ) : entry.text}
          </div>
        </li>
      ))}
      {running && <li ref={end} className="pl-log__line pl-log__line--working"><time /><span className="pl-log__who"><Loader2 size={12} className="pl-spin" aria-hidden /></span><div className="pl-log__text hint">working…</div></li>}
    </ol>
  );
}
