export interface EvidenceGraphNode {
  id: string;
  kind: 'place' | 'report' | 'source';
  label: string;
  entity_key?: string;
  entity_type?: string | null;
  claim_id?: number;
  variable_key?: string;
  value?: string | number | null;
  observed_start?: string | null;
  observed_end?: string | null;
  publisher?: string | null;
  received_at?: string | null;
  review_state?: string;
  source?: string;
  note?: string | null;
  is_new?: boolean;
  focus?: boolean;
}

export interface EvidenceGraphEdge {
  from: string;
  to: string;
  type: string;
  method?: string;
  quality_status?: string;
}

export interface EvidenceGraph {
  entity_key: string | null;
  cutoff: string;
  time_zone: string;
  truncated: boolean;
  nodes: EvidenceGraphNode[];
  edges: EvidenceGraphEdge[];
  summary: {
    reports: number; new_reports: number; places: number; sources: number;
    matching_reports: number; disagrees: number; possible_changes: number;
    shared_declared_origin: number; place_links: number;
    newest_received: string | null; new_window_hours: number;
  };
}
