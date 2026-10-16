// Evidence workspace endpoints (sign-in, overview, reports, imports, reviews). Which of these a person may call is
// decided by the server from their session; the UI only hides what would be refused.
import { http } from './http';
import { clearViews } from '@/lib/viewCache';
import type { Decay, Heatmap, SourceTimeline } from './types/insight';
import type {
  Bootstrap, FieldCheck, ImportMapping, ImportPreview, ImportResult, ObservationInput, ObservationReceipt,
  Overview, ReviewDecision, Role, SessionUser, SourceStatus, SearchResponse, ComparisonResponse, TaskList
} from './types/workspace';

const incident = (key: string) => `/api/incidents/${encodeURIComponent(key)}`;
async function changed<T>(request: Promise<T>): Promise<T> { const result = await request; clearViews(); return result; }

export const workspaceApi = {
  bootstrap: (signal?: AbortSignal) => http.get<Bootstrap>('/api/bootstrap', undefined, signal),
  demoLogin: (role: Role) => http.post<{ user: SessionUser }>('/api/session', { role }),
  logout: () => http.post<{ ok: true }>('/api/logout'),

  overview: (key: string, asOf?: string | null, signal?: AbortSignal) =>
    http.get<Overview>(`${incident(key)}/overview`, { as_of: asOf }, signal),

  searchEvidence: (key: string, query: string, meaning = false, asOf?: string | null, signal?: AbortSignal) =>
    http.get<SearchResponse>(`${incident(key)}/evidence/search`, { q: query, meaning: meaning ? '1' : undefined, as_of: asOf }, signal),
  relatedEvidence: (key: string, claimId: number, asOf?: string | null, signal?: AbortSignal) =>
    http.get<SearchResponse>(`${incident(key)}/evidence/related`, { claim_id: claimId, as_of: asOf }, signal),
  compareEvidence: (key: string, left: number, right: number, asOf?: string | null, signal?: AbortSignal) =>
    http.get<ComparisonResponse>(`${incident(key)}/evidence/compare`, { left, right, as_of: asOf }, signal),

  submitObservation: (key: string, input: ObservationInput) =>
    changed(http.post<ObservationReceipt>(`${incident(key)}/observations`, input)),

  previewImport: (key: string, csv: string, mapping: ImportMapping) =>
    http.post<ImportPreview>(`${incident(key)}/imports/preview`, { csv, mapping }),
  commitImport: (key: string, jobId: string) => changed(http.post<ImportResult>(`${incident(key)}/imports/${jobId}/commit`)),

  review: (key: string, claimId: number, decision: ReviewDecision, rationale: string) =>
    changed(http.post<{ review_id: number; created_at: string }>(`${incident(key)}/reviews`, { claim_id: claimId, decision, rationale })),

  // Analyst views of evidence age (see docs/insight.md)
  heatmap: (key: string, asOf?: string | null, signal?: AbortSignal) =>
    http.get<Heatmap>(`${incident(key)}/insight/heatmap`, { as_of: asOf }, signal),
  sourceTimeline: (key: string, item: { entity_key: string; variable_key: string; scope_key: string }, asOf?: string | null, signal?: AbortSignal) =>
    http.get<SourceTimeline>(`${incident(key)}/insight/timeline`, { ...item, as_of: asOf }, signal),
  decay: (key: string, asOf?: string | null, signal?: AbortSignal) =>
    http.get<Decay>(`${incident(key)}/insight/decay`, { as_of: asOf }, signal),

  sources: (key: string, signal?: AbortSignal) => http.get<SourceStatus[]>(`${incident(key)}/sources`, undefined, signal),
  checks: (key: string, signal?: AbortSignal) => http.get<FieldCheck[]>(`${incident(key)}/checks`, undefined, signal),
  tasks: (key: string, signal?: AbortSignal) => http.get<TaskList>(`${incident(key)}/tasks`, undefined, signal),
  /** Records that reviewed evidence answers a task. The engine closes the task on its next run. */
  resolveTask: (key: string, input: { task_id: number; claim_ids: number[]; rationale: string }) =>
    changed(http.post<{ review_id: number; pending_engine: boolean }>(`${incident(key)}/tasks/resolve`, input))
};
