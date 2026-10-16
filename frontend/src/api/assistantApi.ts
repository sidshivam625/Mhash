import { http } from './http';

export interface AssistantWidget {
  type: string;
  data: unknown;
  evidence_ids: number[];
}

export interface AssistantReply {
  answer: string;
  mode: 'ai' | 'tools';
  facts: string[];
  calls: string[];
  widgets: AssistantWidget[];
  as_of: string | null;
}

export const assistantApi = {
  ask: (incident: string, question: string, context: { entity_key?: string; variable_key?: string; recent?: string[] }) =>
    http.post<AssistantReply>(`/api/incidents/${encodeURIComponent(incident)}/assistant`, { question, context })
};
