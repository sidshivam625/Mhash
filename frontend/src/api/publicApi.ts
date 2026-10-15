// Public-feature endpoints: no sign-in, public incidents only. Responses that contain prose accept a `lang` so the
// server can machine-translate its fixed English wording.
import { http } from './http';
import type {
  AskResult, BriefResult, ChangesResult, CardView, CreatedCard, ExplainResult, Features, LanguageCode,
  PublicView, RouteOptions, RouteResult, RumorResult, SilenceResult
} from './types/public';

const incident = (key: string) => `/api/incidents/${encodeURIComponent(key)}`;

export interface RumorInput {
  text?: string;
  image?: { mime: string; data: string };
  card_code?: string;
  lang: LanguageCode;
}

export const publicApi = {
  features: () => http.get<Features>('/api/features'),
  view: (key: string, signal?: AbortSignal) => http.get<PublicView>(`${incident(key)}/public`, undefined, signal),

  changes: (key: string, since: string, lang: LanguageCode, places?: string[], signal?: AbortSignal) =>
    http.get<ChangesResult>(`${incident(key)}/changes`, { since, lang, places }, signal),
  silence: (key: string, lang: LanguageCode, signal?: AbortSignal) =>
    http.get<SilenceResult>(`${incident(key)}/silence`, { lang }, signal),

  routeOptions: (key: string, signal?: AbortSignal) => http.get<RouteOptions>(`${incident(key)}/routes`, undefined, signal),
  route: (key: string, from: string, to: string, lang: LanguageCode) =>
    http.get<RouteResult>(`${incident(key)}/routes`, { from, to, lang }),

  createCard: (key: string, entityKeys: string[], language: LanguageCode) =>
    http.post<CreatedCard>(`${incident(key)}/cards`, { entity_keys: entityKeys, language }),
  card: (code: string, lang?: LanguageCode, signal?: AbortSignal) =>
    http.get<CardView>(`/api/cards/${encodeURIComponent(code)}`, { lang }, signal),

  /** The server rejects unknown fields, so pick exactly the three that identify the item rather than spreading it. */
  explain: (key: string, item: { entity_key: string; variable_key: string; scope_key: string }, lang: LanguageCode) =>
    http.post<ExplainResult>(`${incident(key)}/explain`, { entity_key: item.entity_key, variable_key: item.variable_key, scope_key: item.scope_key, lang }),
  brief: (key: string, places: string[], since: string | undefined, lang: LanguageCode) =>
    http.post<BriefResult>(`${incident(key)}/brief`, { places, since, lang }),
  rumorCheck: (key: string, input: RumorInput) => http.post<RumorResult>(`${incident(key)}/rumor-check`, input),
  ask: (key: string, question: string, lang: LanguageCode) => http.post<AskResult>(`${incident(key)}/ask`, { question, lang })
};
