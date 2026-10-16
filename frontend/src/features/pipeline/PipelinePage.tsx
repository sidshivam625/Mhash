// Model pipeline: send a report in and watch it become evidence. Every stage lights up as it runs, every worker (rules, the Gemini
// agent, Chronos-2, the freshness networks) says what it did, each input shows its own journey, and the model's forecast and freshness
// curves are drawn at the end. Live runs come from the pipeline server (/api/pipeline, see pipeline/signal_pipeline/server.py); when it
// is not connected, a recorded run is replayed through exactly the same view.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Brain, Database, History, RotateCcw, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { useSession } from '@/state/SessionContext';
import { Composer, type PipelineStatus, type Vocabulary } from './Composer';
import { ActivityLog, FlowRail } from './FlowDiagram';
import { InputJourney } from './InputJourney';
import { ModelCard, type ModelCardData } from './ModelCard';
import { ModelResults } from './ModelResults';
import { STAGE_INFO } from './model';
import { ClaimsView, CompareView, GeminiView, InputsView, LedgerView, ReportView, SeriesView } from './StageViews';
import { useLiveRun, type LiveState } from './live';
import type { RunIndexEntry, RunTrace, StageId } from './types';
import './pipeline.css';
import './live.css';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(url, { signal, cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return null;   // a missing file may come back as the web page
    return (await response.json()) as T;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function StatusStrip({ status }: { status: PipelineStatus | null }) {
  if (!status) return <Badge tone="neutral" small>Live pipeline: not connected · replays only</Badge>;
  const m = status.model;
  return (
    <span className="row pl-status">
      <Badge tone={status.database.ok ? 'ok' : 'bad'} small icon={<Database size={12} aria-hidden />}>{status.database.ok ? 'Evidence database' : 'Database unreachable'}</Badge>
      <Badge tone={status.gemini.available ? 'ok' : 'neutral'} small icon={<Sparkles size={12} aria-hidden />}>{status.gemini.available ? 'Gemini ready' : 'Gemini off'}</Badge>
      <Badge tone={m.state === 'ready' ? 'ok' : m.state === 'loading' ? 'info' : m.state === 'error' || !m.found ? 'bad' : 'neutral'} small icon={<Brain size={12} aria-hidden />}>
        {!m.found ? 'Model files missing' : m.state === 'ready' ? 'Chronos-2 warm' : m.state === 'loading' ? 'Chronos-2 loading…' : m.state === 'error' ? 'Model failed to load' : 'Model cold'}</Badge>
    </span>
  );
}

function Counters({ state }: { state: LiveState }) {
  const finals = state.items.map(i => i.final).filter(Boolean);
  const claims = finals.flatMap(f => f!.claims);
  const accepted = claims.filter(c => c.assertion === 'observation').length;
  const rejected = finals.reduce((a, f) => a + f!.rejections.length, 0);
  const tokens = state.gemini.reduce((a, c) => a + (c.input_tokens ?? 0) + (c.output_tokens ?? 0), 0);
  const scored = state.trace?.model.table.length ?? 0;
  const tiles: [string, string | number, string][] = [
    ['Inputs', state.items.length, `${state.items.filter(i => i.step === 'validated').length} done`],
    ['Claims accepted', accepted, `${claims.length - accepted} unverified · ${rejected} could not use`],
    ['Gemini calls', state.gemini.length, tokens ? `${tokens.toLocaleString()} tokens` : state.options?.llm === false ? 'rules only' : '–'],
    ['Model scores', scored || '–', state.model.decide?.status === 'done' ? `${state.model.decide.entities} places` : state.model.load ? 'working…' : state.options?.model ? 'waiting' : 'not asked'],
    ['Elapsed', `${(state.elapsed / 1000).toFixed(1)} s`, state.phase === 'running' ? 'running' : state.phase === 'done' ? 'finished' : state.phase]
  ];
  return <div className="pl-counters">{tiles.map(([label, value, caption]) => <div key={label}><span className="hint">{label}</span><strong>{value}</strong><span className="hint">{caption}</span></div>)}</div>;
}

function StageDrawer({ id, trace, pdf, onClose }: { id: StageId; trace: RunTrace | null; pdf?: string; onClose: () => void }) {
  const info = STAGE_INFO[id];
  const stage = trace?.stages.find(s => s.id === id);
  const Icon = info.icon;
  let body: React.ReactNode = <p className="hint">The evidence for this step appears when the run reaches it.</p>;
  if (trace && stage) {
    if (id === 'receive' || id === 'judge' || id === 'preprocess') body = <InputsView trace={trace} focus={id} />;
    else if (id === 'understand') body = <GeminiView trace={trace} stage={stage} />;
    else if (id === 'validate') body = <ClaimsView trace={trace} />;
    else if (id === 'ledger') body = <LedgerView trace={trace} stage={stage} />;
    else if (id === 'compare') body = <CompareView stage={stage} />;
    else if (id === 'forecast' || id === 'freshness') body = <SeriesView trace={trace} mode={id} />;
    else body = <ReportView trace={trace} pdf={pdf} />;
  }
  return (
    <section className="pl-drawer" aria-label={`Stage: ${id}`}>
      <header className="row row--between"><h3 className="row"><Icon size={18} aria-hidden /> {stage?.label ?? id}</h3><Button small variant="quiet" onClick={onClose}>Close</Button></header>
      <div className="pl-two"><div><h4>What it does</h4><p>{info.what}</p></div><div><h4>What keeps it honest</h4><p>{info.safeguard}</p></div></div>
      {body}
    </section>
  );
}

function WhereItWent({ trace, role }: { trace: RunTrace; role: string }) {
  const s = trace.run.summary;
  const committed = trace.run.mode === 'committed';
  return (
    <div className="stack">
      {committed
        ? <Notice tone="ok" title={`${s.claims_accepted + s.claims_unverified} claims are now evidence`}>They were written to the append-only ledger as unreviewed evidence. Nothing is trusted until a person reviews it.</Notice>
        : <Notice tone="info" title="Dry run: nothing was written">{role === 'analyst' ? 'Turn on "Write to the evidence ledger" and run again to send these claims into the review queue.' : 'Switch to the Analyst role to write these claims into the evidence ledger and follow them through the product.'}</Notice>}
      <ol className="pl-next">
        <li className={committed ? 'is-on' : ''}><strong>Review queue</strong><span>An analyst accepts or rejects each new claim, with the quote and the source beside it.</span>{role === 'analyst' && <Link className="btn btn--sm" to="/review">Open review queue <ArrowRight size={12} aria-hidden /></Link>}</li>
        <li className={committed ? 'is-on' : ''}><strong>Evidence explorer</strong><span>Each claim with its full history: who said it, when, what else was said, and how it compares.</span>{role !== 'public' && <Link className="btn btn--sm" to="/evidence">Explore evidence <ArrowRight size={12} aria-hidden /></Link>}</li>
        <li className={committed ? 'is-on' : ''}><strong>Situation and analysis</strong><span>The map and the counts update: what is old, what disagrees, what is missing.</span><Link className="btn btn--sm" to={role === 'analyst' ? '/analysis' : '/situation'}>Open overview <ArrowRight size={12} aria-hidden /></Link></li>
        <li><strong>Field checks</strong><span>The verification engine raises a task where evidence is old, unconfirmed or disputed; a responder goes and looks, and their report comes back in at step 1.</span>{role === 'responder' && <Link className="btn btn--sm" to="/field/tasks">My field tasks <ArrowRight size={12} aria-hidden /></Link>}</li>
      </ol>
      {trace.run.needs_a_person.length > 0 && <div><h4>Still needs a person</h4><ul className="plain-list">{trace.run.needs_a_person.map(t => <li key={t}>{t}</li>)}</ul></div>}
    </div>
  );
}

export function PipelinePage() {
  const { role } = useSession();
  const status = useAsync(signal => getJson<PipelineStatus>('/api/pipeline/status', signal), []);
  const index = useAsync(signal => getJson<{ runs: RunIndexEntry[] }>('/pipeline-runs/index.json', signal), []);
  const card = useAsync(signal => getJson<ModelCardData>('/pipeline-runs/model-card.json', signal), []);
  const [incident, setIncident] = useState<string | null>(null);
  const vocabulary = useAsync(signal => incident ? getJson<Vocabulary>(`/api/pipeline/incidents/${encodeURIComponent(incident)}/vocabulary`, signal) : Promise.resolve(null), [incident]);
  const { state, start, replay, reset } = useLiveRun();
  const [selected, setSelected] = useState<StageId | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);
  const live = status.data;
  const runs = index.data?.runs ?? [];
  const entry = runs.find(r => r.file === recorded) ?? runs[0];
  const running = state.phase === 'starting' || state.phase === 'running';
  const onIncident = useCallback((key: string) => setIncident(key), []);

  // While the model is loading, ask again now and then, so the strip turns green without a reload.
  useEffect(() => {
    if (live?.model.state !== 'loading') return;
    const timer = window.setTimeout(status.reload, 5000);
    return () => window.clearTimeout(timer);
  }, [live?.model.state, status.reload]);

  const playRecorded = useCallback(async () => {
    if (!entry) return;
    const trace = await getJson<RunTrace>(`/pipeline-runs/${entry.file}`);
    if (trace) { setSelected(null); replay(trace); }
  }, [entry, replay]);

  const items = state.items;
  const pdf = state.mode === 'replay' ? entry?.pdf : undefined;
  const heading = useMemo(() => state.mode === 'replay' ? `Replaying a recorded run: ${entry?.label ?? ''}` : state.options ? `Live run on ${state.options.incident}` : '', [state.mode, state.options, entry]);

  return (
    <div className="stack stack--lg pipeline">
      <PageHeader eyebrow="MODEL PIPELINE" title="Watch a report become evidence"
        subtitle="Send in a bulletin, a voice note, a spreadsheet or a message typed now. Rules, the Gemini agent, Chronos-2 and the freshness networks each do their part, and you can see every step."
        actions={<StatusStrip status={live} />} />

      <Panel eyebrow="STEP 1" title="Send something in"
        actions={runs.length > 0 && <span className="row">
          {runs.length > 1 && <select className="select select--compact" aria-label="Recorded run" value={entry?.file} onChange={e => setRecorded(e.target.value)} disabled={running}>{runs.map(r => <option key={r.file} value={r.file}>{r.label}</option>)}</select>}
          <Button small onClick={playRecorded} disabled={running}><History size={14} aria-hidden /> Replay a recorded run</Button></span>}>
        {status.loading && !status.data ? <LoadingBlock label="Connecting to the live pipeline…" />
          : live ? <Composer status={live} vocabulary={vocabulary.data} canWrite={role === 'analyst'} running={running} onRun={body => { setSelected(null); start(body); }} onIncident={onIncident} />
            : <Notice tone="info" title="The live pipeline is not connected on this site">Replay a recorded run (button above): it plays back a real run, step by step, through exactly this view. Locally, start it with <code>python -m signal_pipeline serve</code> and set <code>PIPELINE_URL</code> for the app.</Notice>}
      </Panel>

      {state.phase !== 'idle' && (
        <Panel eyebrow="STEP 2" title="Watch it move" subtitle={heading}
          actions={<span className="row">{state.mode === 'replay' && <Badge tone="info" small>recorded run</Badge>}{!running && <Button small variant="quiet" onClick={reset}><RotateCcw size={14} aria-hidden /> Clear</Button>}</span>}>
          <div className="stack">
            {state.error && <Notice tone="error" title="The run stopped">{state.error}</Notice>}
            {state.notices.map(n => <Notice key={n} tone="info">{n}</Notice>)}
            <FlowRail state={state} selected={selected} onSelect={id => setSelected(s => (s === id ? null : id))} />
            {selected && <StageDrawer id={selected} trace={state.trace} pdf={pdf} onClose={() => setSelected(null)} />}
            <div className="pl-watch">
              <div><h4>What each part did</h4><ActivityLog log={state.log} running={running} /></div>
              <Counters state={state} />
            </div>
            <p className="hint">Click any stage to see its evidence. Gemini lines open to show exactly what the agent was asked and what it answered.</p>
          </div>
        </Panel>
      )}

      {items.length > 0 && (
        <Panel eyebrow="STEP 3" title="What happened to each input" subtitle="The words as they arrived, the quotes that became claims, and the reason for everything that was not used.">
          <div className="pl-journeys">{items.map(item => <InputJourney key={item.name} item={item} />)}</div>
        </Panel>
      )}

      {state.trace && (
        <Panel eyebrow="STEP 4" title="What the model concluded" subtitle="Per place: the readings and the Chronos-2 forecast, and how long each source's latest report keeps applying.">
          <ModelResults trace={state.trace} />
        </Panel>
      )}

      {state.trace && (
        <Panel eyebrow="STEP 5" title="Where it goes next" subtitle="The pipeline does not decide what is true. It hands well-formed, sourced, time-stamped evidence to people.">
          <WhereItWent trace={state.trace} role={role} />
        </Panel>
      )}

      {card.data && (
        <Panel eyebrow="UNDER THE HOOD" title="How the models were built" subtitle="From the model team's handoff: the architecture, the real training curves, and what is still not proven.">
          <ModelCard card={card.data} />
        </Panel>
      )}
    </div>
  );
}
