// Evidence workspace endpoints (sign-in, overview, reports, imports, reviews). Which of these a person may call is
// decided by the server from their session; the UI only hides what would be refused.
import { http } from './http';
import type {
  Bootstrap, FieldCheck, ImportMapping, ImportPreview, ImportResult, ObservationInput, ObservationReceipt,
  Overview, ReviewDecision, SessionUser, SourceStatus
} from './types/workspace';

const incident = (key: string) => `/api/incidents/${encodeURIComponent(key)}`;

export const workspaceApi = {
  bootstrap: (signal?: AbortSignal) => http.get<Bootstrap>('/api/bootstrap', undefined, signal),
  login: (token: string) => http.post<{ user: SessionUser }>('/api/session', { token }),
  logout: () => http.post<{ ok: true }>('/api/logout'),

  overview: (key: string, asOf?: string | null, signal?: AbortSignal) =>
    http.get<Overview>(`${incident(key)}/overview`, { as_of: asOf }, signal),

  submitObservation: (key: string, input: ObservationInput) =>
    http.post<ObservationReceipt>(`${incident(key)}/observations`, input),

  previewImport: (key: string, csv: string, mapping: ImportMapping) =>
    http.post<ImportPreview>(`${incident(key)}/imports/preview`, { csv, mapping }),
  commitImport: (key: string, jobId: string) => http.post<ImportResult>(`${incident(key)}/imports/${jobId}/commit`),

  review: (key: string, claimId: number, decision: ReviewDecision, rationale: string) =>
    http.post<{ review_id: number; created_at: string }>(`${incident(key)}/reviews`, { claim_id: claimId, decision, rationale }),

  sources: (key: string, signal?: AbortSignal) => http.get<SourceStatus[]>(`${incident(key)}/sources`, undefined, signal),
  checks: (key: string, signal?: AbortSignal) => http.get<FieldCheck[]>(`${incident(key)}/checks`, undefined, signal)
};
