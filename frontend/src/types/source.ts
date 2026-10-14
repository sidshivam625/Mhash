export type CollectorHealth = 'healthy' | 'degraded' | 'failing' | 'offline';

export interface SourceRegistryItem {
  id: string;
  name: string;
  type: 'Official' | 'Sensor' | 'Field Report' | 'Media Aggregator' | 'Bulletin Archive';
  collectorHealth: CollectorHealth;
  lastContactAt: string;
  latestObservationAt: string;
  observationAge: string;
  isObservationOverdue: boolean;
  originGroup: string;
  upstreamDependency?: string;
  notes: string;
}
