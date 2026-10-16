// Shapes returned by the public-feature API (app/features/public.js and friends).
import type { Entity } from './workspace';

export type LanguageCode = 'en' | 'hi' | 'kn' | 'ja';

export interface Features {
  ai: { provider: string; connected: boolean; public_content: boolean; explain_mode: 'ai' | 'template' };
  voice: boolean;
  screenshots: boolean;
  routes: 'plans' | 'google';
  languages: LanguageCode[];
  refresh_seconds: number;
  max_places: number;
  max_card_items: number;
}

/** What the server says about a piece of evidence at the moment of the request. */
export type ItemState = 'fresh' | 'stale' | 'unconfirmed' | 'unknown_time' | 'no_report' | 'no_rule';

export interface ConflictValue {
  claim_id: number;
  value: string | null;
  observed_end: string | null;
  source: string;
  review_state: string;
}

export interface PublicItem {
  id: string;
  entity_key: string;
  name: string;
  entity_type: string;
  variable_key: string;
  variable_name: string;
  scope_key: string;
  state: ItemState;
  value: string | null;
  raw_value: string | number | null;
  claim_id: number | null;
  observed_end: string | null;
  age_seconds: number | null;
  limit_seconds: number | null;
  threshold_basis: string | null;
  stale_at: string | null;
  source: string | null;
  publisher: string | null;
  verified_origins: number;
  expired: boolean;
  newer_unreviewed: { value: string | null; observed_end: string | null; review_state: string } | null;
  conflict: { kind: 'disagreement' | 'possible_state_change'; pending: boolean; values: ConflictValue[] } | null;
}

export interface PublicView {
  incident: { incident_key: string; name: string; hazard_type: string; data_mode: string };
  now: string;
  time_zone: string;
  default_language: LanguageCode;
  features: Features;
  counts: Partial<Record<ItemState, number>>;
  items: PublicItem[];
  places: Entity[];
  truncated: boolean;
}

/** Fields shared by every response that can be machine-translated. */
export interface Translatable {
  translated: boolean;
}

export type ChangeKind = 'changed' | 'conflict' | 'expired' | 'went_stale' | 'new' | 'reconfirmed';

export interface ChangeEntry {
  kind: ChangeKind;
  id: string;
  entity_key: string;
  name: string;
  variable_key: string;
  variable_name: string;
  was: string | null;
  was_state: ItemState | null;
  was_observed_end: string | null;
  was_expired: boolean;
  was_disputed: boolean;
  now: string | null;
  observed_end: string | null;
  state: ItemState;
  expired: boolean;
  disputed: boolean;
  text: string;
}

export interface ChangesResult extends Translatable {
  since: string;
  clamped: boolean;
  now: string;
  time_zone: string;
  headline: string;
  changes: ChangeEntry[];
  counts: Record<ChangeKind, number>;
  unchanged: number;
}

export type SilenceCause = 'source_down' | 'nothing_reported' | 'never_reported';

export interface SilentPlace {
  id: string;
  entity_key: string;
  name: string;
  variable_key: string;
  variable_name: string;
  cause: SilenceCause;
  last_report_at: string | null;
  silent_seconds: number | null;
  last_value?: string | null;
  contribute: { entity_key: string; variable_key: string } | null;
  text: string;
}

export interface FeedStatus {
  dataset_key: string;
  source: string;
  last_received_at: string | null;
  status: 'active' | 'quiet' | 'failing';
  usual_gap_seconds: number | null;
  reports: number;
}

export interface SilenceResult extends Translatable {
  now: string;
  time_zone: string;
  silent: SilentPlace[];
  counts: Record<SilenceCause, number>;
  total: number;
  feeds: FeedStatus[];
}

export interface RouteOptions {
  now: string;
  options: { from: { entity_key: string; name: string }[]; to: { entity_key: string; name: string }[]; provider: string };
}

export interface RouteSegment {
  entity_key: string;
  name: string;
  status: 'open' | 'restricted' | 'closed' | 'other' | 'no_report';
  value: string | null;
  variable_name: string | null;
  freshness: ItemState;
  observed_end: string | null;
  age_seconds: number | null;
  stale_at: string | null;
  source: string | null;
  conflict: boolean;
}

export interface RouteResult extends Translatable {
  now: string;
  time_zone: string;
  from: string;
  to: string;
  fallback: string | null;
  method: 'corridor' | 'registered' | 'google';
  length_m: number | null;
  covered_fraction: number | null;
  segments: RouteSegment[];
  weakest: { entity_key: string; name: string; age_seconds: number; observed_end: string } | null;
  summary: { closed: number; restricted: number; stale: number; no_report: number; total: number };
  lines: string[];
  note: string;
  destination: { text: string }[];
}

export interface CardItemSummary {
  name: string;
  variable_name: string;
  value: string | null;
  state: ItemState;
}

export interface CreatedCard {
  code: string;
  url: string;
  image_url: string;
  as_of: string;
  stale_by: string | null;
  time_zone: string;
  language: LanguageCode;
  items: CardItemSummary[];
}

export interface CardChange {
  id: string;
  name: string;
  kind: 'gone' | 'changed' | 'expired' | 'went_stale' | 'disputed';
  was?: string | null;
  now?: string | null;
  text: string;
}

export interface CardStatus extends Translatable {
  code: string;
  as_of: string;
  stale_by: string | null;
  age_seconds: number;
  state: 'unchanged' | 'past_limit' | 'changed';
  changed: CardChange[];
  unchanged: number;
  headline: string;
}

export interface FrozenCardItem {
  id: string;
  entity_key: string;
  name: string;
  variable_key: string;
  variable_name: string;
  value: string | null;
  state: ItemState;
  observed_end: string | null;
  stale_at: string | null;
  source: string | null;
}

export interface CardView {
  code: string;
  incident: { incident_key: string; name: string };
  time_zone: string;
  now: string;
  as_of: string;
  stale_by: string | null;
  items: FrozenCardItem[];
  status: CardStatus;
}

export interface GroundedText extends Translatable {
  text: string;
  mode: 'ai' | 'template';
  fallback_reason: string | null;
  language: LanguageCode;
  facts: string[];
  time_zone: string;
}

export type ExplainResult = GroundedText & { item: PublicItem };
export type BriefResult = GroundedText & { now: string };

export type Verdict =
  | 'matches_latest' | 'matches_but_stale' | 'outdated' | 'conflicts'
  | 'newer_than_ours' | 'unreviewed_report' | 'no_evidence' | 'not_understood';

export interface RumorClaim {
  quote?: string;
  verdict: Verdict;
  explanation: string;
  name: string | null;
}

export interface RumorResult extends Translatable {
  extraction: 'rules' | 'ai' | 'card';
  own_card: (CardStatus & { code: string }) | null;
  claims: RumorClaim[];
  copies: { source: string; observed_end: string | null; similarity: number; observed_end_text: string | null }[];
  headline: string;
  note: string;
}

export interface AskResult extends Translatable {
  answer: string;
  answer_en?: string;
  mode: 'ai' | 'rules';
  lines: string[];
  calls: string[];
  language: LanguageCode;
  time_zone: string;
  /** The rules could not place the question: the answer says so and `suggestions` are things that can be asked. */
  unsupported?: boolean;
  suggestions?: string[];
}

/** Control frames the voice bridge sends as JSON text (app/features/live.js). */
export type VoiceEvent =
  | { type: 'ready'; input_rate: number; output_rate: number; max_seconds: number }
  | { type: 'transcript'; role: 'user' | 'assistant'; text: string }
  | { type: 'tool'; name: string; args: Record<string, unknown>; lines: string[]; widgets?: { type: string; data: unknown; evidence_ids: number[] }[] }
  | { type: 'turn' }
  | { type: 'interrupted' }
  | { type: 'playback'; active: boolean }
  | { type: 'flag'; reasons: string[]; message: string }
  | { type: 'error'; message: string }
  | { type: 'closed' };
