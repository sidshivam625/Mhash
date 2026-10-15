// Pure helpers for the three insight charts: scales, heat classes, and the plain-language reading of a decay curve.
import type { DecayCurve } from '@/api/types/insight';
import { formatDuration } from './time';

export interface Scale {
  (value: number): number;
  domain: [number, number];
}

export function linear(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = domain, [r0, r1] = range, span = d1 - d0 || 1;
  const fn = ((v: number) => r0 + ((v - d0) / span) * (r1 - r0)) as Scale;
  fn.domain = domain;
  return fn;
}

/** Logarithmic scale for gaps in seconds (decay curves span minutes to a day). */
export function log(domain: [number, number], range: [number, number]): Scale {
  const [d0, d1] = [Math.log(Math.max(domain[0], 1)), Math.log(Math.max(domain[1], 2))], [r0, r1] = range;
  const fn = ((v: number) => r0 + ((Math.log(Math.max(v, 1)) - d0) / (d1 - d0 || 1)) * (r1 - r0)) as Scale;
  fn.domain = domain;
  return fn;
}

/** Evenly spaced tick values across a domain. */
export function ticks(domain: [number, number], count: number): number[] {
  return Array.from({ length: count }, (_, i) => domain[0] + ((domain[1] - domain[0]) * i) / Math.max(1, count - 1));
}

export type HeatClass = 'none' | 'fresh' | 'aging' | 'stale' | 'old';

/**
 * How worrying is a report of this age, relative to the freshness limit for that property? The class is also written as
 * text in the legend and tooltips, so colour is never the only signal.
 */
export function heatClass(ageSeconds: number | null, limitSeconds: number | null): HeatClass {
  if (ageSeconds === null) return 'none';
  if (!limitSeconds) return 'fresh';
  const ratio = ageSeconds / limitSeconds;
  return ratio <= 0.5 ? 'fresh' : ratio <= 1 ? 'aging' : ratio <= 3 ? 'stale' : 'old';
}

export const HEAT_LABEL: Record<HeatClass, string> = {
  none: 'No usable report yet', fresh: 'Well inside the limit', aging: 'Approaching the limit', stale: 'Past the limit', old: 'Far past the limit (over 3 times)'
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What a decay curve says about its limit, in words. Mirrors the server's verdicts and never overstates them. */
export function readCurve(curve: DecayCurve, target: number): string {
  const limit = curve.limit_seconds === null ? null : formatDuration(curve.limit_seconds);
  const from = curve.measured_from_s === null ? '' : formatDuration(curve.measured_from_s);
  switch (curve.verdict) {
    case 'stricter_than_needed':
      return `At the ${limit} limit, ${pct(curve.agreement_at_limit ?? 0)} of independent report pairs still agreed. Agreement can only understate how long a state lasts, so this limit is stricter than the evidence requires.`;
    case 'looser_than_needed':
      return `Only ${pct(curve.agreement_at_limit ?? 0)} of report pairs still agreed at the ${limit} limit, even though reports agree ${pct(curve.rate_at_shortest ?? 0)} of the time at short gaps. That points to real change, so the limit may be too loose.`;
    case 'close_to_target':
      return `${pct(curve.agreement_at_limit ?? 0)} of report pairs still agreed at the ${limit} limit, close to the ${pct(target)} target.`;
    case 'noisy_reports':
      return `Reports agree only ${pct(curve.rate_at_shortest ?? 0)} of the time even at the shortest gap we can measure (${from}). Report errors and real change look the same here, so this curve cannot say whether the ${limit} limit is right. More reliable sources are needed first.`;
    case 'limit_shorter_than_measurable':
      return `Reports are rarely closer in time than ${from}, so agreement at the ${limit} limit cannot be measured. At ${from} it is ${pct(curve.rate_at_shortest ?? 0)}.`;
    case 'limit_longer_than_measured':
      return `The ${limit} limit is longer than the gaps we could measure, so the curve does not reach it.`;
    case 'no_limit':
      return 'No freshness limit is defined for this property, so there is nothing to compare the curve with.';
    default:
      return 'Not enough independent report pairs to say anything yet.';
  }
}
