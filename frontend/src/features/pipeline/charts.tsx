// The two pictures of the model stage, as plain SVG (the app has no chart library, and its CSP forbids inline styles).
import { linear } from '@/lib/insight';
import { memberBand, percent, shortSource } from './model';
import type { Chart, ChartSource } from './types';

const W = 640, H = 280, L = 52, R = 16, T = 16, B = 42;
const hhmm = (ms: number) => new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

function ticks(a: number, b: number, n = 5): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/** What we held, and what Chronos-2 expects next. For a state (open / blocked) the history is shown as dots on one lane per state. */
export function SeriesChart({ chart, cutoff }: { chart: Chart; cutoff: string | null }) {
  const history = chart.history.map(h => ({ ...h, ms: Date.parse(h.t) })).filter(h => Number.isFinite(h.ms));
  const nowMs = cutoff ? Date.parse(cutoff) : Math.max(...history.map(h => h.ms));
  const forecast = chart.forecast ?? [];
  const endMs = forecast.length ? nowMs + Math.max(...forecast.map(p => p.h)) * 1000 : Math.max(nowMs, ...history.map(h => h.ms));
  const startMs = Math.min(...history.map(h => h.ms), nowMs);
  const x = linear([startMs, endMs > startMs ? endMs : startMs + 3600_000], [L, W - R]);

  if (chart.kind === 'categorical') {
    const states = [...new Set(history.map(h => String(h.v)))];
    const y = linear([0, Math.max(1, states.length - 1)], [H - B - 20, T + 20]);
    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${chart.place}, ${chart.property}: ${history.length} reports over time, by state`} className="pl-chart">
        {states.map((s, i) => <g key={s}><line x1={L} x2={W - R} y1={y(i)} y2={y(i)} className="pl-grid" /><text x={L - 6} y={y(i) + 4} className="pl-axis" textAnchor="end">{s.replaceAll('_', ' ')}</text></g>)}
        {ticks(startMs, endMs, 4).map(t => <text key={t} x={x(t)} y={H - B + 18} className="pl-axis" textAnchor="middle">{hhmm(t)}</text>)}
        <line x1={x(nowMs)} x2={x(nowMs)} y1={T} y2={H - B} className="pl-now" /><text x={x(nowMs) + 4} y={T + 10} className="pl-now-label">model's &quot;now&quot;</text>
        {history.map((h, i) => <circle key={i} cx={x(h.ms)} cy={y(states.indexOf(String(h.v)))} r={4} className={`pl-dot pl-dot--${h.review}`}><title>{`${h.v} (${h.source}) ${hhmm(h.ms)}`}</title></circle>)}
      </svg>
    );
  }

  const numbers = history.map(h => Number(h.v));
  const lows = [...numbers, ...forecast.map(p => p.p10)], highs = [...numbers, ...forecast.map(p => p.p90)];
  const pad = (Math.max(...highs) - Math.min(...lows) || 1) * 0.1;
  const y = linear([Math.min(...lows) - pad, Math.max(...highs) + pad], [H - B, T]);
  const at = (p: { h: number }) => x(nowMs + p.h * 1000);
  const band = forecast.length
    ? `M${forecast.map(p => `${at(p).toFixed(1)} ${y(p.p90).toFixed(1)}`).join(' L')} L${[...forecast].reverse().map(p => `${at(p).toFixed(1)} ${y(p.p10).toFixed(1)}`).join(' L')} Z` : '';
  const median = forecast.map((p, i) => `${i ? 'L' : 'M'}${at(p).toFixed(1)} ${y(p.median).toFixed(1)}`).join(' ');
  const unit = chart.unit ? ` ${chart.unit}` : '';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" className="pl-chart"
      aria-label={`${chart.place}, ${chart.property}: ${history.length} readings${forecast.length ? ` and a Chronos-2 forecast to ${Math.round(Math.max(...forecast.map(p => p.h)) / 3600)} hours` : ', no forecast'}`}>
      {ticks(y.domain[0], y.domain[1], 5).map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="pl-grid" /><text x={L - 6} y={y(v) + 4} className="pl-axis" textAnchor="end">{Number(v.toFixed(2))}</text></g>)}
      <text x={12} y={T + 4} className="pl-axis">{chart.unit ?? ''}</text>
      {ticks(startMs, endMs, 5).map(t => <text key={t} x={x(t)} y={H - B + 18} className="pl-axis" textAnchor="middle">{hhmm(t)}</text>)}
      {band && <path d={band} className="pl-band"><title>Chronos-2 80% band (10th to 90th percentile)</title></path>}
      {forecast[0]?.cal && <>
        <path d={forecast.map((p, i) => `${i ? 'L' : 'M'}${at(p).toFixed(1)} ${y((p.cal?.[1] ?? p.median)).toFixed(1)}`).join(' ')} className="pl-cal" />
        <path d={forecast.map((p, i) => `${i ? 'L' : 'M'}${at(p).toFixed(1)} ${y((p.cal?.[0] ?? p.median)).toFixed(1)}`).join(' ')} className="pl-cal"><title>Calibrated 90% interval</title></path>
      </>}
      {median && <path d={median} className="pl-median"><title>Chronos-2 median forecast</title></path>}
      <line x1={x(nowMs)} x2={x(nowMs)} y1={T} y2={H - B} className="pl-now" /><text x={x(nowMs) + 4} y={T + 10} className="pl-now-label">model's &quot;now&quot;</text>
      {history.map((h, i) => <circle key={i} cx={x(h.ms)} cy={y(Number(h.v))} r={3} className={`pl-dot pl-dot--${h.review}`}><title>{`${Number(h.v).toFixed(2)}${unit} (${shortSource(h.source)}) ${hhmm(h.ms)}${h.review === 'preview' ? ', from this run' : ''}`}</title></circle>)}
    </svg>
  );
}

const SOURCE_CLASSES = 6;

/** How long each source's latest report keeps applying: the chance it still describes reality, now and over the next 24 hours. */
export function FreshnessChart({ sources, selected, showMembers }: { sources: ChartSource[]; selected: number; showMembers: boolean }) {
  const steps = Math.max(...sources.map(s => s.curve.length)) - 1;
  const x = linear([0, steps], [L, W - R]), y = linear([0, 1], [H - B, T]);
  const line = (curve: number[]) => curve.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const chosen = sources[selected];
  const band = chosen ? memberBand(chosen.members) : null;
  const bandPath = band ? `M${band.hi.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' L')} L${[...band.lo].map((v, i) => [i, v] as const).reverse().map(([i, v]) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' L')} Z` : '';
  const hours = [0, 1, 6, 12, 24].filter(h => h * 4 <= steps);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" className="pl-chart"
      aria-label={`How long each source's latest report keeps applying. ${sources.map(s => `${shortSource(s.source)}: ${percent(s.still_applies_now)} now`).join('; ')}`}>
      {[0, 0.25, 0.5, 0.75, 1].map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0.5 ? 'pl-half' : 'pl-grid'} /><text x={L - 6} y={y(v) + 4} className="pl-axis" textAnchor="end">{Math.round(v * 100)}%</text></g>)}
      {hours.map(h => <g key={h}><line x1={x(h * 4)} x2={x(h * 4)} y1={T} y2={H - B} className="pl-grid" /><text x={x(h * 4)} y={H - B + 18} className="pl-axis" textAnchor="middle">{h === 0 ? 'now' : `+${h} h`}</text></g>)}
      <text x={W - R} y={y(0.5) - 5} className="pl-axis" textAnchor="end">below this: more likely out of date than not</text>
      {bandPath && <path d={bandPath} className={`pl-band pl-s${selected % SOURCE_CLASSES}`}><title>Range of the three networks</title></path>}
      {showMembers && chosen?.members.map((m, i) => <path key={i} d={line(m)} className={`pl-member pl-s${selected % SOURCE_CLASSES}`}><title>{`Network ${i + 1}`}</title></path>)}
      {sources.map((s, i) => <path key={s.source} d={line(s.curve)} className={`pl-curve pl-s${i % SOURCE_CLASSES}${i === selected ? ' is-selected' : ''}`}><title>{shortSource(s.source)}</title></path>)}
    </svg>
  );
}

export const sourceClass = (i: number) => `pl-s${i % SOURCE_CLASSES}`;
