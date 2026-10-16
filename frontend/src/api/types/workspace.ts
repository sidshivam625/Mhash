// Shapes returned by the workspace API (app/service.js). Field names are the server's, snake_case included, so a
// response can be read against the backend code without translating it.

import type { Features } from './public';

export type Role = 'analyst' | 'responder';
/** 'demo' lets anyone switch roles without a key. It exists only for development and supervised demos. */
/** google: staff sign in with a Google account. demo: role buttons, local use only. none: staff sign-in is not set up. */
export type AuthMode = 'google' | 'demo' | 'none';
export type DataMode = 'live' | 'synthetic' | 'archive';
export type GeoJsonGeometry = { type: string; coordinates: unknown };

export interface SessionUser {
  role: Role;
  name: string;
  incidents: string[];
}

export interface IncidentSummary {
  incident_key: string;
  name: string;
  hazard_type: string;
  data_mode: DataMode;
  description: string | null;
}

export interface Variable {
  variable_key: string;
  display_name: string;
  value_kind: 'categorical' | 'count' | 'continuous' | string;
  canonical_unit: string | null;
  unit_symbol: string | null;
  allowed_values: string[] | null;
  valid_min: number | null;
  valid_max: number | null;
}

export interface Bootstrap {
  incidents: IncidentSummary[];
  variables: Variable[];
  entity_types: { entity_type: string; description: string }[];
  units: { unit_key: string; symbol: string }[];
  now: string;
  user: SessionUser | null;
  auth_mode: AuthMode;
  features?: Features;
}

export type ReviewState = 'accepted' | 'not_required' | 'pending' | 'rejected';

export interface Evidence {
  claim_id: number;
  record_id: number;
  entity_key: string;
  name: string;
  entity_type: string;
  variable_key: string;
  scope_key: string;
  value_num: number | null;
  value_text: string | null;
  unit_key: string | null;
  observed_start: string | null;
  observed_end: string | null;
  ingested_at: string;
  scenario_received_at: string | null;
  expires_at: string | null;
  note: string | null;
  source: string;
  publisher: string;
  source_url: string | null;
  review_state: ReviewState;
  verified_origin_id: number | null;
  declared_origin_key: string | null;
  age_seconds: number | null;
  geometry: GeoJsonGeometry | null;
}

export interface SearchHit {
  claim_id: number;
  record_id: number;
  entity_key: string;
  name: string;
  entity_type: string;
  variable_key: string;
  scope_key: string;
  value_num: number | null;
  value_text: string | null;
  unit_key: string | null;
  observed_start: string | null;
  observed_end: string | null;
  ingested_at: string;
  scenario_received_at: string | null;
  source: string;
  publisher: string;
  source_url: string | null;
  review_state: ReviewState;
  verified_origin_id: number | null;
  verified_origin_key: string | null;
  declared_origin_key: string | null;
  passage: string;
  passage_kind: 'quoted_passage' | 'report_text' | 'report_note' | 'structured_summary';
  language_code: string;
  matched_by: ('recent' | 'lexical' | 'semantic' | 'provenance')[];
  relationship_to_source?: string | null;
}

export interface SearchResponse {
  rows: SearchHit[];
  query: string;
  source_claim_id?: number | null;
  semantic_state: 'not_requested' | 'disabled' | 'unavailable' | 'unindexed' | 'available';
}

export interface ComparisonResponse {
  left: SearchHit;
  right: SearchHit;
  comparison: {
    classification: string;
    reason: string;
    provenance: string | null;
    rule_version: string;
  };
  cutoff: string;
}

export type Freshness = 'recent' | 'stale' | 'missing' | 'unconfirmed' | 'unknown_time' | 'no_rule';

export interface FreshnessRule {
  max_age_seconds: number;
  threshold_basis: 'product_rule' | 'expert_assumption' | 'calibrated_estimate';
  notes: string | null;
}

export interface Card {
  entity_key: string;
  name: string;
  entity_type: string;
  geometry: GeoJsonGeometry | null;
  variable_key: string;
  scope_key: string;
  current: Evidence | null;
  latest_report: Evidence | null;
  freshness: Freshness;
  comparison: { kind: 'disagreement' | 'possible_state_change'; pending: boolean; claim_ids: number[] } | null;
  age_seconds: number | null;
  delay_seconds: number | null;
  verified_origins: number;
  rule: FreshnessRule | null;
  evidence_count: number;
  expired: boolean;
}

export interface Entity {
  entity_key: string;
  name: string;
  entity_type: string;
  geometry: GeoJsonGeometry | null;
}

export interface Overview {
  incident: { incident_key: string; name: string; data_mode: DataMode };
  cutoff: string;
  /** IANA zone the incident is reported in; every time on screen is shown in it. */
  time_zone: string;
  cards: Card[];
  entities: Entity[];
  submission_fields: { entity_key: string; variable_key: string }[];
  channels: ('public' | 'responder' | 'import')[];
  replay_range: { first_known_at: string; server_now: string } | null;
  evidence: Evidence[];
  truncated: boolean;
  coverage: { tracked_properties: number; complete_inventory: boolean };
}

export interface SourceStatus {
  dataset_key: string;
  title: string;
  update_mode: string;
  requires_review: boolean;
  health: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  newest_observation_at: string | null;
}

export interface FieldCheck {
  task_id: number;
  status: string;
  required_observation: string;
  variable_key: string | null;
  due_at: string | null;
  priority_rank: number | null;
  reason_codes: string[];
  reason_descriptions: Record<string, string>;
  desired_observation_after: string | null;
  entity_key: string;
  name: string;
}

export type TaskStatus = 'proposed' | 'assigned' | 'in_progress' | 'submitted' | 'reviewed' | 'resolved' | 'cancelled';

/** A report observed after the task was raised, for the same place and property: a candidate answer. */
export interface TaskAnswer {
  claim_id: number;
  review_state: ReviewState;
  observed_end: string | null;
  value_num: number | null;
  value_text: string | null;
  unit_key: string | null;
}

/** A check the engine raised from the evidence picture. The ranking is a stated product rule, not a model output. */
export interface VerificationTask {
  task_id: number;
  status: TaskStatus;
  priority_rank: number | null;
  priority_policy: string;
  priority_factors: { policy_note?: string; tier?: number; age_seconds?: number | null; limit_seconds?: number | null; age_ratio?: number | null };
  reason_codes: string[];
  required_observation: string;
  assigned_role: string | null;
  created_at: string;
  desired_observation_after: string | null;
  variable_key: string;
  entity_key: string;
  name: string;
  entity_type: string;
  resolved_at: string | null;
  answers: TaskAnswer[];
}

export interface TaskList {
  tasks: VerificationTask[];
  /** The database's own descriptions of each reason code. */
  reasons: Record<string, string>;
}

export interface ObservationInput {
  client_id: string;
  entity_key: string;
  variable_key: string;
  value: string | number;
  observed_at: string | null;
  scope_key: string;
  note: string;
}

export interface ObservationReceipt {
  duplicate: boolean;
  record_id: number;
  claim_id?: number;
  ingested_at?: string;
  review_state?: 'pending';
  observed_at?: string | null;
}

export type ReviewDecision = 'accept' | 'reject' | 'needs_info';

export interface ImportMapping {
  entity_key: string;
  variable_key: string;
  value: string;
  observed_at: string;
  record_key: string;
  scope_key: string;
  unit_key: string;
}

export interface ImportOutcome {
  row: number;
  status: 'ready' | 'quarantine';
  entity_key?: string;
  variable_key?: string;
  observed_at?: string | null;
  value?: string | number | null;
  scope_key?: string;
  reason?: string;
}

export interface ImportPreview {
  job_id: string;
  total: number;
  ready: number;
  quarantined: number;
  unknown_times: number;
  outcomes: ImportOutcome[];
}

export interface ImportResult {
  imported: number;
  duplicates: number;
  quarantined: number;
  job_id: string;
}
