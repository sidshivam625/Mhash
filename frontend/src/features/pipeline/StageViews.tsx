// What you see when you pick a stage: the evidence for that step, in the order a visitor would ask about it.
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Notice } from '@/components/ui/Notice';
import { FreshnessChart, SeriesChart, sourceClass } from './charts';
import { claimValue, conflictLabel, formatMs, highlight, hoursUntilBelow, KIND_LABEL, percent, PURPOSE_LABEL, rejectionLabel, shortSource } from './model';
import type { Claim, RunTrace, Stage, TraceItem } from './types';

const WARNING_TEXT: Record<string, string> = {
  from_speech: 'Heard in speech', uncertain_speech: 'Unclear speech', no_exact_event_time_not_admitted_as_numeric_snapshot: 'No exact time stated', wording_is_negated: 'Says it is NOT so',
  wording_is_questioned: 'Phrased as a question', wording_is_uncertain: 'Doubtful wording', wording_is_planned: 'A plan, not an observation'
};
const warningText = (w: string) => (w.startsWith('timezone_assumed') ? `Time zone assumed (${w.split(':')[1] ?? 'incident zone'})` : WARNING_TEXT[w] ?? w.replaceAll('_', ' '));

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return <div className="table-wrap"><table className="table"><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

function DoerPill({ by }: { by: string }) {
  return <span className={`pl-pill pl-pill--${by === 'llm' ? 'gemini' : 'rules'}`}>{by === 'llm' ? 'Gemini' : 'Rules'}</span>;
}

// ---- receive, judge, preprocess ------------------------------------------------------------------------------------------
export function InputsView({ trace, focus }: { trace: RunTrace; focus: 'receive' | 'judge' | 'preprocess' }) {
  const head = focus === 'receive' ? ['Input', 'Size', 'First seen', 'Fingerprint'] : focus === 'judge' ? ['Input', 'Judged as', 'Confidence', 'By', 'Why'] : ['Input', 'Read as', 'Steps taken', 'Read', 'Left out', 'Time'];
  return (
    <Table head={head}>
      {trace.items.map(item => (
        <tr key={item.name}>
          <td><strong>{item.name}</strong><div className="hint">{item.source}</div></td>
          {focus === 'receive' && <><td>{item.bytes < 1024 ? `${item.bytes} B` : `${(item.bytes / 1024).toFixed(1)} KB`}</td><td>{new Date(item.received_at).toLocaleString()}</td><td><code>{item.sha256.slice(0, 8)}</code></td></>}
          {focus === 'judge' && <>
            <td><Badge tone={item.judge.kind === 'unknown' ? 'bad' : 'info'} small>{KIND_LABEL[item.judge.kind] ?? item.judge.kind}</Badge></td>
            <td><div className="pl-meter" role="img" aria-label={`${Math.round(item.judge.confidence * 100)}% confident`}><span style={{ width: `${Math.round(item.judge.confidence * 100)}%` }} /></div><span className="hint">{Math.round(item.judge.confidence * 100)}%</span></td>
            <td><DoerPill by={item.judge.by} /></td><td>{item.judge.reasons[0] ?? ''}</td></>}
          {focus === 'preprocess' && <>
            <td>{item.modality === 'speech' ? 'Speech' : item.modality === 'table' ? 'Table' : item.modality === 'series' ? 'Series' : 'Text'}</td>
            <td><details><summary>{item.judge.plan.slice(0, 2).join(' → ') || 'none'}</summary><ol className="pl-steps">{item.judge.plan.map(p => <li key={p}>{p}</li>)}</ol>
              {item.notes.length > 0 && <ul className="plain-list">{item.notes.map(n => <li key={n} className="hint">{n}</li>)}</ul>}</details></td>
            <td>{item.claims.length}</td><td>{item.rejections.length}</td><td>{formatMs((item.timings.read_ms ?? 0))}</td></>}
        </tr>
      ))}
    </Table>
  );
}

// ---- understand (Gemini) -------------------------------------------------------------------------------------------------
function Transcript({ item }: { item: TraceItem }) {
  const t = item.transcript!;
  const quotes = item.claims.map(c => c.passage ?? '').filter(Boolean);
  return (
    <article className="pl-card">
      <header className="row row--between"><h4>Heard in {item.name}</h4><span className="hint">{t.language || 'language unknown'} · {t.unclear} unclear</span></header>
      <ol className="pl-transcript">
        {t.segments.map((s, i) => (
          <li key={i}>{highlight(s.text, quotes).map((part, j) => part.hit ? <mark key={j} title="This sentence became a claim">{part.text}</mark> : <span key={j}>{part.text}</span>)}
            {!s.clear && <Badge tone="warn" small>unclear</Badge>}</li>
        ))}
      </ol>
      <p className="hint">Highlighted sentences became claims. Gemini wrote this from the recording; the recording itself is kept, and the place names are checked against the registry, because speech recognition can mishear names.</p>
    </article>
  );
}

export function GeminiView({ trace, stage }: { trace: RunTrace; stage: Stage }) {
  const g = trace.models.gemini;
  if (stage.status === 'skipped') return <Notice tone="info" title="Gemini was not used in this run">Everything was read by rules alone. Rules handle tables and structured text well; Gemini adds free prose and speech.</Notice>;
  const proposed = Number(stage.counts.claims_proposed ?? 0), accepted = Number(stage.counts.claims_accepted ?? 0);
  return (
    <div className="stack">
      <Table head={['What Gemini was asked', 'Model', 'Calls', 'Cached', 'Tokens in / out', 'Time']}>
        {g.by_purpose.map(p => <tr key={p.purpose}><td>{PURPOSE_LABEL[p.purpose] ?? p.purpose}</td><td><code>{p.model}</code></td><td>{p.calls}</td><td>{p.cached}</td><td>{p.input_tokens.toLocaleString()} / {p.output_tokens.toLocaleString()}</td><td>{formatMs(p.latency_ms)}</td></tr>)}
      </Table>
      <div className="pl-funnel" aria-label="From proposals to accepted claims">
        <div><strong>{proposed}</strong><span>claims proposed by Gemini</span></div><span aria-hidden>→</span>
        <div><strong>{accepted}</strong><span>passed our checks</span></div><span aria-hidden>→</span>
        <div><strong>{trace.run.summary.rejected}</strong><span>could not be used (next step shows why)</span></div>
      </div>
      {trace.items.filter(i => i.transcript).map(item => <Transcript key={item.name} item={item} />)}
      {trace.items.filter(i => !i.transcript && i.llm_calls.some(c => c.purpose === 'extract_claims') && i.claims.length).map(item => (
        <article className="pl-card" key={item.name}>
          <h4>{item.name}: quotes Gemini found that became claims</h4>
          <ul className="plain-list">{item.claims.slice(0, 3).map((c, i) => <li key={i}><blockquote>“{c.passage}”</blockquote><span className="hint">→ {c.place} · {c.property.replaceAll('_', ' ')} · {claimValue(c)}</span></li>)}</ul>
          {item.claims.length > 3 && <p className="hint">and {item.claims.length - 3} more.</p>}
        </article>
      ))}
    </div>
  );
}

// ---- validate ------------------------------------------------------------------------------------------------------------
export function ClaimsView({ trace }: { trace: RunTrace }) {
  const [tab, setTab] = useState<'accepted' | 'unverified' | 'rejected'>('accepted');
  const [input, setInput] = useState('all');
  const [all, setAll] = useState(false);
  const items = input === 'all' ? trace.items : trace.items.filter(i => i.name === input);
  const claims = items.flatMap(i => i.claims.map(c => ({ ...c, item: i.name })));
  const accepted = claims.filter(c => c.assertion === 'observation'), unverified = claims.filter(c => c.assertion !== 'observation');
  const rejected = items.flatMap(i => i.rejections.map(r => ({ ...r, item: i.name })));
  const rows = tab === 'accepted' ? accepted : unverified;
  const shown = all ? rows : rows.slice(0, 12);
  const tabs = [['accepted', `Accepted (${accepted.length})`], ['unverified', `Unverified (${unverified.length})`], ['rejected', `Could not use (${rejected.length})`]] as const;
  return (
    <div className="stack">
      <div className="row row--between">
        <div className="segmented" role="tablist" aria-label="Claim outcome">
          {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={`segmented__option${tab === key ? ' is-active' : ''}`} onClick={() => setTab(key)}><span>{label}</span></button>)}
        </div>
        <select className="select select--compact" aria-label="Show claims from" value={input} onChange={e => setInput(e.target.value)}>
          <option value="all">All inputs</option>{trace.items.map(i => <option key={i.name} value={i.name}>{i.name}</option>)}
        </select>
      </div>
      {tab !== 'rejected' ? (
        <>
          <p className="hint">{tab === 'accepted' ? 'Each of these is well-formed, about a place and property we track, and in a known unit. None is verified yet: every one waits for a person.' : 'Negated, doubtful, planned or unclear wording. Kept so it can be seen, never counted as an observed state.'}</p>
          <Table head={['Input', 'Place', 'Property', 'Value', 'When', 'Notes']}>
            {shown.map((c: Claim & { item: string }, i) => (
              <tr key={i}><td>{c.item}</td><td>{c.place}</td><td>{c.property.replaceAll('_', ' ')}</td><td><strong>{claimValue(c)}</strong></td>
                <td>{c.observed_at ? new Date(c.observed_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'time unknown'}{c.time_basis === 'inferred' ? ' (assumed zone)' : ''}</td>
                <td>{c.warnings.length ? c.warnings.map(w => <Badge key={w} tone="warn" small>{warningText(w)}</Badge>) : <span className="hint">none</span>}</td></tr>
            ))}
          </Table>
          {rows.length > 12 && !all && <button type="button" className="btn btn--sm" onClick={() => setAll(true)}>Show all {rows.length}</button>}
        </>
      ) : (
        <>
          <p className="hint">Things we saw and did not turn into evidence. Each says why. Nothing disappears silently.</p>
          <Table head={['Input', 'Why not', 'What it said', 'Did you mean']}>
            {rejected.map((r, i) => <tr key={i}><td>{r.item}</td><td><strong>{rejectionLabel(r.reason)}</strong><div className="hint">{r.detail}</div></td><td className="pl-quote">{r.excerpt ? `“${r.excerpt.slice(0, 140)}”` : ''}</td>
              <td>{r.suggestions.map(s => <span key={s} className="pl-chip">{s}</span>)}</td></tr>)}
          </Table>
        </>
      )}
    </div>
  );
}

// ---- ledger --------------------------------------------------------------------------------------------------------------
export function LedgerView({ trace, stage }: { trace: RunTrace; stage: Stage }) {
  const total = trace.run.summary.claims_accepted + trace.run.summary.claims_unverified;
  return (
    <div className="stack">
      {stage.status === 'dry'
        ? <Notice tone="info" title="Dry run: nothing was written">These {total} claims are exactly what would be stored, each as unreviewed evidence. Running with <code>--commit</code> writes them.</Notice>
        : <Notice tone="ok" title={`${stage.counts.claims_stored} claims stored`}>They are in the evidence ledger, waiting for review. Nothing is overwritten.</Notice>}
      <ol className="pl-steps pl-steps--flow">
        <li><strong>Ledger</strong><span>append-only evidence, with when we first saw it</span></li>
        <li><strong>Review queue</strong><span>a person accepts or rejects each claim</span></li>
        <li><strong>Engine</strong><span>raises verification tasks where evidence is old, unconfirmed or in dispute</span></li>
      </ol>
    </div>
  );
}

// ---- compare -------------------------------------------------------------------------------------------------------------
export function CompareView({ stage }: { stage: Stage }) {
  const entries = Object.entries(stage.counts).map(([key, n]) => ({ key, n: Number(n), ...conflictLabel(key) })).sort((a, b) => b.n - a.n);
  if (stage.status === 'skipped' || !entries.length) return <Notice tone="info" title="Not run">{stage.detail}</Notice>;
  const max = Math.max(...entries.map(e => e.n), 1);
  return (
    <ul className="pl-bars">
      {entries.map(e => (
        <li key={e.key}><div className="row row--between"><strong>{e.title}</strong><span>{e.n.toLocaleString()}</span></div>
          <div className="pl-meter pl-meter--wide"><span className={e.serious ? 'is-serious' : ''} style={{ width: `${(e.n / max) * 100}%` }} /></div><p className="hint">{e.meaning}</p></li>
      ))}
    </ul>
  );
}

// ---- forecast and freshness ----------------------------------------------------------------------------------------------
const FEATURE_GROUPS: [string, string][] = [
  ['How old and how late', 'how long since the reading, delivery and processing delays, how long the source has been silent'],
  ['How regular the data is', 'readings seen, gaps, how often it reports'],
  ['Where it is heading', 'recent and long-run trend, how fast it is changing'],
  ['What Chronos-2 expects', 'how far and how widely the forecast moves, against what the report claims'],
  ['Who agrees', 'direct conflicts, differences in time, independent and dependent confirmations'],
  ['Who said it', 'how often this source was right before, how well the quote was read']
];

export function SeriesView({ trace, mode }: { trace: RunTrace; mode: 'forecast' | 'freshness' }) {
  const charts = trace.model.charts;
  const [index, setIndex] = useState(0);
  const [pick, setPick] = useState(0);
  const [members, setMembers] = useState(false);
  const chart = charts[Math.min(index, charts.length - 1)];
  const sources = chart?.sources ?? [];
  const table = useMemo(() => trace.model.table.filter(r => chart && r.place === chart.place && r.property === chart.property), [trace, chart]);
  if (!chart) return <Notice tone="info" title="Nothing to draw">{trace.model.note || 'The model stage was not run.'}</Notice>;
  return (
    <div className="stack">
      <div className="pl-chips" role="tablist" aria-label="Pick a place and property">
        {charts.map((c, i) => <button key={`${c.entity_key}|${c.property}`} type="button" role="tab" aria-selected={i === index} className={`pl-chip pl-chip--button${i === index ? ' is-active' : ''}`} onClick={() => { setIndex(i); setPick(0); }}>
          {c.place} · {c.property.replaceAll('_', ' ')}{c.forecast ? ' · forecast' : ''}</button>)}
      </div>
      {trace.model.preview_note && <p className="hint">{trace.model.preview_note}</p>}
      {mode === 'forecast' ? (
        <>
          <SeriesChart chart={chart} cutoff={trace.model.cutoff} />
          {chart.forecast
            ? <p className="hint">Dots: readings we held (hollow: from this run, not yet stored). Shaded band: Chronos-2&apos;s 10th–90th percentile. Line: its median. The vertical line is the moment the model was asked.</p>
            : chart.kind === 'categorical'
              ? <Notice tone="info" title="A state has no forecast">Chronos-2 forecasts numbers. For states such as open or blocked, the freshness networks (next step) judge how long a report keeps applying.</Notice>
              : <Notice tone="warn" title="No forecast for this series">Chronos-2 needs at least 24 readings on a regular 15-minute grid. This series is irregular or too short, so we show the readings and say so, rather than invent a forecast.</Notice>}
        </>
      ) : (
        <>
          <FreshnessChart sources={sources} selected={pick} showMembers={members} />
          <div className="row row--between">
            <p className="hint">Each line: the chance that source&apos;s latest report still describes the situation, from now to 24 hours ahead. Pale area: where the three networks disagree.</p>
            <label className="row"><input type="checkbox" checked={members} onChange={e => setMembers(e.target.checked)} /> <span className="hint">Show the three networks</span></label>
          </div>
          <ul className="pl-sources">
            {sources.map((s, i) => {
              const row = table.find(r => r.source === s.source);
              const drop = hoursUntilBelow(s.curve);
              return (
                <li key={s.source}><button type="button" className={`pl-source ${sourceClass(i)}${i === pick ? ' is-active' : ''}`} aria-pressed={i === pick} onClick={() => setPick(i)}>
                  <span className="pl-source__name"><i aria-hidden />{shortSource(s.source)}</span>
                  <span className="pl-source__claim">said {typeof s.claim_value === 'number' ? Number(s.claim_value.toFixed(2)) : String(s.claim_value ?? '?').replaceAll('_', ' ')}{chart.unit ? ` ${chart.unit}` : ''}</span>
                  <span className="pl-source__now"><strong>{percent(s.still_applies_now)}</strong> still applies now</span>
                  <span className="hint">{percent(row?.still_applies_in?.['1h'])} in 1 h · {percent(row?.still_applies_in?.['6h'])} in 6 h · {percent(row?.still_applies_in?.['24h'])} in 24 h</span>
                  <span className="hint">{drop === null ? 'stays above 50% for 24 h' : drop === 0 ? 'already below 50%' : `drops below 50% after ${drop} h`}</span>
                  {s.losing_relevance && <Badge tone="warn" small>losing relevance</Badge>}
                </button></li>
              );
            })}
          </ul>
          <details className="pl-card"><summary><strong>What the networks read</strong> ({trace.models.ensemble.features ?? 48} facts about each report)</summary>
            <ul className="plain-list">{FEATURE_GROUPS.map(([title, text]) => <li key={title}><strong>{title}:</strong> <span className="hint">{text}</span></li>)}</ul>
            <p className="hint">{trace.models.ensemble.members ?? 3} networks with the same design are trained separately. Where they disagree, the model is unsure, and the pale area widens. Calibration status: {trace.models.ensemble.calibration ?? 'unknown'}.</p></details>
        </>
      )}
    </div>
  );
}

// ---- report --------------------------------------------------------------------------------------------------------------
export function ReportView({ trace, pdf }: { trace: RunTrace; pdf?: string }) {
  return (
    <div className="stack">
      <div>
        <h4>Still needs a person</h4>
        {trace.run.needs_a_person.length
          ? <ul className="plain-list">{trace.run.needs_a_person.map(t => <li key={t}>{t}</li>)}</ul>
          : <p className="hint">Nothing. Every input was understood.</p>}
      </div>
      {pdf && <a className="btn btn--primary" href={`/pipeline-runs/${pdf}`} download>Download the full report (PDF)</a>}
    </div>
  );
}
