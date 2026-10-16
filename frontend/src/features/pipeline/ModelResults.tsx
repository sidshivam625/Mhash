// What the model concluded, place by place: on the left what we held and what Chronos-2 expects next, on the right how long each
// source's latest report keeps applying according to the freshness networks. Each source also gets one sentence in plain words.
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Notice } from '@/components/ui/Notice';
import { FreshnessChart, SeriesChart, sourceClass } from './charts';
import { hoursUntilBelow, percent, shortSource } from './model';
import type { Chart, ChartSource, RunTrace } from './types';

function said(s: ChartSource, chart: Chart): string {
  const v = typeof s.claim_value === 'number' ? Number(s.claim_value.toFixed(2)) : String(s.claim_value ?? '?').replaceAll('_', ' ');
  return `${v}${chart.unit && typeof s.claim_value === 'number' ? ` ${chart.unit}` : ''}`;
}

function age(s: ChartSource, cutoff: string | null): string {
  if (!s.claim_observed_at || !cutoff) return '';
  const h = (Date.parse(cutoff) - Date.parse(s.claim_observed_at)) / 3600_000;
  return h < 1 ? `${Math.max(0, Math.round(h * 60))} min old` : h < 48 ? `${h.toFixed(1)} h old` : `${(h / 24).toFixed(1)} days old`;
}

function sentence(s: ChartSource, chart: Chart): string {
  const drop = hoursUntilBelow(s.curve);
  const when = s.claim_observed_at ? new Date(s.claim_observed_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'an unknown time';
  const life = drop === null ? 'and stays above 50% for the next 24 hours' : drop === 0 ? 'and is already more likely out of date than not' : `and falls below 50% in about ${drop < 1 ? `${Math.round(drop * 60)} minutes` : `${drop} hours`}`;
  return `${shortSource(s.source)} said ${said(s, chart)} (${when}). The networks give ${percent(s.still_applies_now)} that this still holds now, ${life}.`;
}

export function ModelResults({ trace }: { trace: RunTrace }) {
  const charts = trace.model.charts;
  const [index, setIndex] = useState(() => Math.max(0, charts.findIndex(c => c.forecast)));
  const [pick, setPick] = useState(0);
  const [members, setMembers] = useState(false);
  if (!trace.model.status.startsWith('candidate')) {
    return <Notice tone="info" title="The model did not run in this run">{trace.model.note || 'Turn on "Chronos-2 + freshness networks" and run again.'}</Notice>;
  }
  if (!charts.length) return <Notice tone="info" title="Nothing for the model to judge">None of the places in this run carry a property the model was trained for.</Notice>;
  const chart = charts[Math.min(index, charts.length - 1)]!;
  const spread = (s: ChartSource) => s.spread?.[0] ?? 0;            // disagreement between the three networks about "now"
  const f1 = chart.forecast?.find(p => p.h === 3600), f24 = chart.forecast?.at(-1);
  return (
    <div className="stack">
      <div className="pl-chips" role="tablist" aria-label="Place and property">
        {charts.map((c, i) => <button key={`${c.entity_key}|${c.property}`} type="button" role="tab" aria-selected={i === index}
          className={`pl-chip pl-chip--button${i === index ? ' is-active' : ''}`} onClick={() => { setIndex(i); setPick(0); }}>
          {c.place} · {c.property.replaceAll('_', ' ')}{c.forecast ? ' · forecast' : ''}</button>)}
      </div>
      <div className="pl-results">
        <section>
          <h4>What we held, and what Chronos-2 expects</h4>
          <SeriesChart chart={chart} cutoff={trace.model.cutoff} />
          {chart.forecast && f1 && f24
            ? <p className="pl-verdict">Chronos-2 expects <strong>{f1.median.toFixed(2)} {chart.forecast_unit ?? chart.unit}</strong> in 1 hour (80% band {f1.p10.toFixed(2)}–{f1.p90.toFixed(2)}) and <strong>{f24.median.toFixed(2)}</strong> in 24 hours (band {f24.p10.toFixed(2)}–{f24.p90.toFixed(2)}). The band widens because the future is less certain.</p>
            : chart.kind === 'categorical'
              ? <p className="hint">A state (open, closed, full) has no number to forecast. The freshness networks on the right still judge how long each report keeps applying.</p>
              : <p className="hint">No forecast: Chronos-2 needs at least 24 readings on a regular 15-minute grid up to the moment it is asked. We say so rather than invent one.</p>}
          <p className="hint">Dots: reports we held (hollow: from this run). Line and band: Chronos-2 median and 10th–90th percentile. Dashed line: the moment the model was asked.</p>
        </section>
        <section>
          <div className="row row--between"><h4>How long each report keeps applying</h4>
            <label className="row hint"><input type="checkbox" checked={members} onChange={e => setMembers(e.target.checked)} /> show the 3 networks</label></div>
          <FreshnessChart sources={chart.sources} selected={Math.min(pick, chart.sources.length - 1)} showMembers={members} />
          <ul className="pl-readings">
            {chart.sources.map((s, i) => (
              <li key={s.source}>
                <button type="button" className={`pl-reading ${sourceClass(i)}${i === pick ? ' is-active' : ''}`} aria-pressed={i === pick} onClick={() => setPick(i)}>
                  <span className="pl-reading__now"><strong>{percent(s.still_applies_now)}</strong><span>model, now</span><span className="pl-reading__age">{age(s, trace.model.cutoff)}</span></span>
                  <span>{sentence(s, chart)}{spread(s) > 0.15 && <> <Badge tone="warn" small>networks disagree</Badge></>}{s.losing_relevance && <> <Badge tone="warn" small>losing relevance</Badge></>}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="hint"><strong>Read the model beside the age.</strong> A plain age rule says the newest report is the most current. Where the networks disagree with that (for example, scoring an hour-old reading low and a day-old one high after an abrupt change), the model is showing a known weakness of a candidate trained only on simulated incidents. That is why it never replaces the rules.</p>
      {trace.model.preview_note && <p className="hint">{trace.model.preview_note}</p>}
      <p className="hint">Candidate model: trained on simulated incidents and not yet benchmarked on held-out or real data. Shown beside the rule-based age check, never instead of it.</p>
    </div>
  );
}
