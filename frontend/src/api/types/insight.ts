// Shapes returned by the analyst insight endpoints (app/features/insight.js).

export interface HeatmapColumn {
  t: string;
  fresh: number;
  stale: number;
  none: number;
}

export interface HeatmapRow {
  id: string;
  entity_key: string;
  name: string;
  entity_type: string;
  variable_key: string;
  scope_key: string;
  limit_seconds: number | null;
  threshold_basis: string | null;
  /** Age in seconds of the newest usable report at each column; null = nothing usable yet. */
  cells: (number | null)[];
  stale_share: number;
}

export interface Heatmap {
  cutoff: string;
  time_zone: string;
  truncated: boolean;
  start: string | null;
  end: string;
  columns: HeatmapColumn[];
  rows: HeatmapRow[];
}

export interface TimelineReport {
  claim_id: number;
  source_key: string;
  source: string;
  structured: boolean;
  observed_at: string;
  known_at: string;
  delay_seconds: number;
  value: string | number | null;
  review_state: 'accepted' | 'not_required' | 'pending' | 'rejected';
  declared_origin: string | null;
}

export interface SourceTimeline {
  cutoff: string;
  time_zone: string;
  entity_key: string;
  name: string;
  variable_key: string;
  scope_key: string;
  limit_seconds: number | null;
  threshold_basis: string | null;
  sources: { key: string; title: string; reports: number; median_delay_seconds: number | null }[];
  reports: TimelineReport[];
}

export interface DecayBin {
  from_s: number;
  to_s: number;
  mid_s: number;
  n: number;
  agree: number;
  rate: number | null;
  lo: number;
  hi: number;
}

export type DecayVerdict =
  | 'stricter_than_needed' | 'close_to_target' | 'looser_than_needed' | 'noisy_reports'
  | 'limit_shorter_than_measurable' | 'limit_longer_than_measured' | 'not_enough_data' | 'no_limit';

export interface DecayCurve {
  variable_key: string;
  name: string;
  entity_type: string;
  limit_seconds: number | null;
  threshold_basis: string | null;
  pairs: number;
  copies_excluded: number;
  bins: DecayBin[];
  half_life_seconds: number | null;
  persistence_age_seconds: number | null;
  agreement_at_limit: number | null;
  measured_from_s: number | null;
  measured_to_s: number | null;
  rate_at_shortest: number | null;
  verdict: DecayVerdict;
}

export interface Decay {
  cutoff: string;
  time_zone: string;
  truncated: boolean;
  target_agreement: number;
  min_bin_pairs: number;
  curves: DecayCurve[];
  skipped: { variable_key: string; reason: string }[];
}
