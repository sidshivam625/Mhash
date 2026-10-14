export type EvidenceStatus =
  | 'supported'
  | 'ageing'
  | 'contested'
  | 'unknown'
  | 'delayed'
  | 'pending_review';

export type EvidenceSeverity = 'normal' | 'amber' | 'red' | 'green' | 'blue';

export interface EvidenceRecord {
  id: string;
  incidentId: string;
  entityId: string;
  entityName: string;
  featureId: string;
  featureName: string;
  sourceId: string;
  sourceName: string;
  originId: string;
  value: string;
  units?: string;
  observedAt: string;
  publishedAt: string;
  availableAt: string;
  validFrom?: string;
  validTo?: string;
  status: EvidenceStatus;
  statusLabel: string;
  severityLevel: EvidenceSeverity;
  reason: string;
  flags: string[];
  originalUrl?: string;
  locationScope?: string;
  freshnessIndex?: number;
  conflictScore?: number;
}
