// Multi-source timeline for ONE property: a lane per source. Each report is a line from when it was OBSERVED (open dot)
// to when it ARRIVED here (filled dot); the line is the delivery delay. Reading across lanes answers "who said what, how
// late, and why do the sources disagree": a source can be right and still too late to matter.
import { useMemo } from 'react';
import type { SourceTimeline as Timeline, TimelineReport } from '@/api/types/insight';
import { formatClock, formatDuration, formatWhen } from '@/lib/time';
import { linear, ticks } from '@/lib/insight';

const LANE_H = 44, LABEL_W = 210, TOP = 26, AXIS_H = 28, WIDTH = 1100, PAD_R = 24;
const HUES = 6;

const valueText = (v: TimelineReport['value']) => String(v ?? 'unknown').replaceAll('_', ' ');

export function SourceTimeline({ timeline }: { timeline: Timeline }) {
  const { reports, sources, time_zone: tz, cutoff } = timeline;
  const values = useMemo(() => [...new Set(reports.map(r => valueText(r.value)))], [reports]);
  const cutoffMs = Date.parse(cutoff);
  const t0 = Math.min(...reports.map(r => Date.parse(r.observed_at))), t1 = Math.max(cutoffMs, ...reports.map(r => Date.parse(r.known_at)));
  const plotW = WIDTH - LABEL_W - PAD_R, x = linear([t0, t1], [LABEL_W, LABEL_W + plotW]);
  const height = TOP + sources.length * LANE_H + AXIS_H;

  return (
    <figure className="timeline-chart">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={`Timeline of reports about ${timeline.name} from ${sources.length} sources`}>
        {sources.map((s, i) => {
          const y = TOP + i * LANE_H + LANE_H / 2;
          return (
            <g key={s.key}>
              <line x1={LABEL_W} x2={LABEL_W + plotW} y1={y} y2={y} className="tl-lane" />
              <text x={0} y={y - 2} className="tl-source">{s.title.length > 32 ? `${s.title.slice(0, 31)}…` : s.title}<title>{s.title}</title></text>
              <text x={0} y={y + 13} className="tl-meta">{s.reports} report{s.reports === 1 ? '' : 's'}{s.median_delay_seconds !== null ? ` · usually ${formatDuration(s.median_delay_seconds)} late` : ''}</text>
            </g>
          );
        })}

        {reports.map(r => {
          const lane = sources.findIndex(s => s.key === r.source_key), y = TOP + lane * LANE_H + LANE_H / 2;
          const xo = x(Date.parse(r.observed_at)), xa = x(Date.parse(r.known_at)), hue = values.indexOf(valueText(r.value)) % HUES;
          const state = r.review_state;
          return (
            <g key={r.claim_id} className={`tl-report tl-report--${state} tl-hue-${hue}`}>
              <title>{`${r.source}: ${valueText(r.value)}. Observed ${formatClock(r.observed_at, tz)}, arrived ${formatClock(r.known_at, tz)} (${formatDuration(r.delay_seconds)} later). ${state.replaceAll('_', ' ')}.`}</title>
              <line x1={xo} x2={Math.max(xo, xa)} y1={y} y2={y} className="tl-delay" />
              <circle cx={xo} cy={y} r={5} className="tl-observed" />
              <circle cx={xa} cy={y} r={4} className="tl-arrived" />
              <text x={xo} y={y - 10} className="tl-value" textAnchor="middle">{valueText(r.value)}{state === 'rejected' ? ' ✕' : state === 'pending' ? ' ?' : ''}</text>
            </g>
          );
        })}

        <line x1={x(cutoffMs)} x2={x(cutoffMs)} y1={TOP - 8} y2={height - AXIS_H} className="tl-cutoff" />
        <text x={x(cutoffMs)} y={TOP - 12} className="tl-meta" textAnchor="end">view time</text>
        {ticks([t0, t1], 5).map((t, i, all) => (
          <text key={t} x={x(t)} y={height - 8} className="heatmap__axis" textAnchor={i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'middle'}>
            {formatWhen(new Date(t).toISOString(), tz, cutoff)}
          </text>
        ))}
      </svg>
      <figcaption className="heatmap__legend">
        <span className="legend-item"><svg width="30" height="12" aria-hidden><circle cx="6" cy="6" r="5" className="tl-observed" /><line x1="6" x2="24" y1="6" y2="6" className="tl-delay" /><circle cx="24" cy="6" r="4" className="tl-arrived" /></svg>observed, then arrived (the line is the delay)</span>
        <span className="legend-item">“?” awaiting review</span><span className="legend-item">“✕” rejected</span>
      </figcaption>
    </figure>
  );
}
