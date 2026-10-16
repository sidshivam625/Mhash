// The shape of a run trace (pipeline/signal_pipeline/trace.py, schema "signal-run-trace/1"). The page only draws this file.

export type StageId = 'receive' | 'judge' | 'preprocess' | 'understand' | 'validate' | 'ledger' | 'compare' | 'forecast' | 'freshness' | 'report';

export interface RunIndexEntry {
  file: string; label: string; started_at: string; incident: string; items: number; claims: number; model: boolean; gemini_calls: number; pdf?: string;
}

export interface Stage {
  id: StageId; label: string; status: 'done' | 'dry' | 'skipped'; ms: number; counts: Record<string, number | string | null>; detail: string;
}

export interface LlmCall { purpose: string; model: string; cached: boolean; latency_ms: number; input_tokens: number | null; output_tokens: number | null; thinking_tokens: number | null; prompt_preview?: string | null; response_preview?: string | null }

export interface Claim {
  place: string; entity_key: string | null; property: string; value: number | string; unit: string | null; observed_at: string | null; time_basis: string;
  assertion: string; warnings: string[]; passage: string | null;
}

export interface Rejection { reason: string; detail: string; excerpt: string; suggestions: string[] }

export interface TraceItem {
  name: string; source: string; sha256: string; bytes: number; received_at: string; modality: string;
  judge: { kind: string; confidence: number; by: string; reasons: string[]; plan: string[]; needs: string[] };
  timings: { judge_ms?: number; read_ms?: number; validate_ms?: number }; notes: string[]; classification: { category?: string; urgency?: string } | null;
  transcript: { text: string; language: string; segments: { text: string; clear: boolean }[]; unclear: number } | null;
  stored: Record<string, unknown> | null; llm_calls: LlmCall[]; claims: Claim[]; rejections: Rejection[]; text?: string | null;
}

export interface PurposeUse { purpose: string; model: string; calls: number; cached: number; latency_ms: number; input_tokens: number; output_tokens: number; thinking_tokens: number }

export interface ChartSource {
  source: string; claim_value: number | string | null; claim_observed_at: string | null; still_applies_now: number; curve: number[]; members: number[][]; spread: number[];
  losing_relevance: boolean | null; losing_by_horizon: Record<string, boolean> | null;
}

export interface ForecastPoint { h: number; median: number; p10: number; p90: number; cal: number[] | null }

export interface Chart {
  place: string; entity_key: string; property: string; kind: 'numeric' | 'categorical'; unit: string | null;
  history: { t: string; v: number | string; source: string; review: string }[]; forecast: ForecastPoint[] | null; forecast_unit: string | null; sources: ChartSource[];
}

export interface TableRow {
  place: string; property: string; source: string; still_applies_now: number; still_applies_in: Record<string, number> | null; losing_relevance: boolean | null;
  head_disagreement: number | null; forecast: Record<string, { median: number; p10_p90: number[]; calibrated_90: number[] | null }> | null; forecast_unit: string | null;
}

export interface RunTrace {
  schema: string;
  run: { incident_key: string; incident_name: string; started_at: string; finished_at: string; mode: 'dry_run' | 'committed'; data_note: string; recorded: boolean; label: string; live?: boolean;
         summary: { items: number; read: number; claims_accepted: number; claims_unverified: number; rejected: number; llm_calls: number }; needs_a_person: string[] };
  stages: Stage[];
  models: {
    gemini: { models: { fast: string; main: string }; by_purpose: PurposeUse[]; calls: number; cached: number; latency_ms: number; input_tokens: number; output_tokens: number; thinking_tokens: number; roles: string[] };
    chronos: { id: string | null; revision: string | null; frozen: boolean; provider: string | null; device: string | null; load_ms: number | null; decide_ms: number | null };
    ensemble: { members: number | null; features: number | null; calibration: string | null; bundle_id: string | null };
  };
  items: TraceItem[];
  model: { status: string; note: string; cutoff: string | null; skipped: Record<string, number>; preview_included: number; preview_note?: string; pending_included: number; sources: string[]; charts: Chart[]; table: TableRow[] };
  limitations: string[];
}
