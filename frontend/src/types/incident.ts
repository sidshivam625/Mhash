export type IncidentLifecycle = 'active' | 'monitoring' | 'contained' | 'archived' | 'historical_replay';

export interface Incident {
  id: string;
  title: string;
  hazardType: string;
  region: string;
  lifecycle: IncidentLifecycle;
  startedAt: string;
  lastUpdatedAt: string;
  summary: string;
  officialSourcesCount: number;
  openTasksCount: number;
  isFollowed?: boolean;
}
