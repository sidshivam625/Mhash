import { http } from './http';
import type { EvidenceGraph } from './types/graph';

export const graphApi = {
  get: (incident: string, entity = '', signal?: AbortSignal) =>
    http.get<EvidenceGraph>(`/api/incidents/${encodeURIComponent(incident)}/graph`, { entity }, signal)
};
