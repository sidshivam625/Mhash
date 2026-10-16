// Information decay curves, one small chart per variable: for two independent reports of the same place and property
// a given time apart, how often do they still agree? The vertical line is the freshness limit currently in force and the
// dashed horizontal line is the agreement a limit should correspond to. Agreement is measured between reports, not against
// the truth: report errors lower it, so it never overstates how long a state lasts (checked against simulated ground truth).
import type { Decay, DecayCurve } from '@/api/types/insight';
import { Badge, type Tone } from '@/components/ui/Badge';
import { formatDuration } from '@/lib/time';
import { linear, log, readCurve } from '@/lib/insight';

const W = 520, H = 250, L = 44, R = 14, T = 14, B = 40;
const X_TICKS = [300, 900, 3600, 4 * 3600, 12 * 3600, 24 * 3600];
const VERDICT: Record<DecayCurve['verdict'], { label: string; tone: Tone }> = {
  stricter_than_needed: { label: 'Limit stricter than needed', tone: 'info' },
  looser_than_needed: { label: 'Limit may be too loose', tone: 'warn' },
  close_to_target: { label: 'Limit close to target', tone: 'ok' },
  noisy_reports: { label: 'Reports too noisy to judge', tone: 'neutral' },
  limit_shorter_than_measurable: { label: 'Limit shorter than measurable', tone: 'neutral' },
  limit_longer_than_measured: { label: 'Limit beyond measured range', tone: 'neutral' },
  not_enough_data: { label: 'Not enough data', tone: 'neutral' },
  no_limit: { label: 'No limit defined', tone: 'neutral' }
};
const BASIS = { product_rule: 'a product rule', expert_assumption: 'an expert assumption', calibrated_estimate: 'a calibrated estimate' } as const;

function Curve({ curve, target, minPairs, baseline }: { curve: DecayCurve; target: number; minPairs: number; baseline: boolean }) {
  const last = curve.bins.at(-1)?.to_s ?? 86400;
  const x = log([Math.max(120, curve.bins[0]?.mid_s ?? 300), Math.max(last, 3600)], [L, W - R]), y = linear([0, 1], [H - B, T]);
  const solid = curve.bins.filter(b => b.rate !== null && b.n >= minPairs), faint = curve.bins.filter(b => b.rate !== null && b.n < minPairs);
  const path = (bins: typeof solid) => bins.map((b, i) => `${i ? 'L' : 'M'}${x(b.mid_s).toFixed(1)} ${y(b.rate ?? 0).toFixed(1)}`).join(' ');
  const fit = curve.half_life_seconds;
  const fitPath = fit ? Array.from({ length: 40 }, (_, i) => { const g = Math.exp(Math.log(solid[0]?.mid_s ?? 300) + (i / 39) * (Math.log(last) - Math.log(solid[0]?.mid_s ?? 300))); return `${i ? 'L' : 'M'}${x(g).toFixed(1)} ${y(2 ** (-g / fit)).toFixed(1)}`; }).join(' ') : null;
  const { label, tone } = VERDICT[curve.verdict];

  return (
    <article className="decay-card">
      <header className="decay-card__head">
        <h3>{curve.name}</h3>
        <Badge tone={tone} small>{label}</Badge>
      </header>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Agreement between independent reports about ${curve.name} by time apart. ${readCurve(curve, target)}`}>
        {[0, 0.25, 0.5, 0.75, 1].map(v => (
          <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="dc-grid" /><text x={L - 6} y={y(v) + 4} className="dc-axis" textAnchor="end">{Math.round(v * 100)}%</text></g>
        ))}
        {X_TICKS.filter(t => t >= x.domain[0] && t <= x.domain[1]).map(t => (
          <g key={t}><line x1={x(t)} x2={x(t)} y1={T} y2={H - B} className="dc-grid" /><text x={x(t)} y={H - B + 16} className="dc-axis" textAnchor="middle">{formatDuration(t)}</text></g>
        ))}
        <text x={(L + W - R) / 2} y={H - 6} className="dc-axis" textAnchor="middle">time between the two reports</text>

        <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} className="dc-target"><title>{`Target agreement ${Math.round(target * 100)}%`}</title></line>
        {curve.limit_seconds && curve.limit_seconds >= x.domain[0] && curve.limit_seconds <= x.domain[1] && (
          <g><line x1={x(curve.limit_seconds)} x2={x(curve.limit_seconds)} y1={T} y2={H - B} className="dc-limit" />
            <text x={x(curve.limit_seconds) + 4} y={T + 10} className="dc-limit-label">limit {formatDuration(curve.limit_seconds)}</text></g>
        )}
        {baseline && fitPath && <path d={fitPath} className="dc-fit"><title>{`Age-only baseline, half-life ${formatDuration(fit)}`}</title></path>}
        {solid.length > 1 && <path d={path(solid)} className="dc-line" />}
        {[...faint, ...solid].map(b => (
          <g key={b.from_s} className={b.n >= minPairs ? '' : 'dc-faint'}>
            <title>{`${formatDuration(b.from_s)}–${formatDuration(b.to_s)} apart: ${Math.round((b.rate ?? 0) * 100)}% agreed (${b.agree} of ${b.n} pairs; 95% range ${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}%)`}</title>
            <line x1={x(b.mid_s)} x2={x(b.mid_s)} y1={y(b.hi)} y2={y(b.lo)} className="dc-ci" />
            <circle cx={x(b.mid_s)} cy={y(b.rate ?? 0)} r={4} className="dc-point" />
          </g>
        ))}
      </svg>
      <p className="decay-card__read">{readCurve(curve, target)}</p>
      <p className="hint">
        {curve.pairs.toLocaleString()} independent report pairs{curve.copies_excluded ? ` (${curve.copies_excluded.toLocaleString()} copy pairs left out)` : ''}.
        {curve.limit_seconds ? ` Current limit: ${formatDuration(curve.limit_seconds)}, ${curve.threshold_basis ? BASIS[curve.threshold_basis as keyof typeof BASIS] ?? curve.threshold_basis : 'basis unknown'}.` : ''}
        {curve.persistence_age_seconds ? ` Agreement first drops below ${Math.round(target * 100)}% at about ${formatDuration(curve.persistence_age_seconds)}.` : ''}
      </p>
    </article>
  );
}

export function DecayCurves({ decay, baseline = false }: { decay: Decay; baseline?: boolean }) {
  return (
    <div className="stack">
      <div className="decay-grid">
        {decay.curves.map(c => <Curve key={c.variable_key} curve={c} target={decay.target_agreement} minPairs={decay.min_bin_pairs} baseline={baseline} />)}
      </div>
      {decay.skipped.length > 0 && (
        <p className="hint">Not shown: {decay.skipped.map(s => `${s.variable_key.replaceAll('_', ' ')} (${s.reason})`).join('; ')}.</p>
      )}
    </div>
  );
}
