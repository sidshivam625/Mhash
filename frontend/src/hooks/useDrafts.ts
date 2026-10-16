import type { ObservationInput } from '@/api/types/workspace';
import { useIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useStoredState } from './useStoredState';

export const MAX_DRAFTS = 100;

/**
 * Observations written while offline, kept on this device until sent. Each carries its own client_id, so sending the
 * same draft twice (a retry after a dropped connection) can never create two records on the server.
 */
export function useDrafts() {
  const { incident } = useIncident();
  const { user } = useSession();
  const [drafts, setDrafts] = useStoredState<ObservationInput[]>(`signal-drafts:${incident?.incident_key ?? 'none'}:${user?.name ?? 'anon'}`, []);

  /** Throws if the notebook is full, so the form can tell the person instead of silently dropping the draft. */
  function add(draft: ObservationInput): void {
    if (drafts.some(d => d.client_id === draft.client_id)) return;
    if (drafts.length >= MAX_DRAFTS) throw new Error(`The device notebook is full (${MAX_DRAFTS} drafts). Send or remove some first.`);
    setDrafts([...drafts, draft]);
  }
  const remove = (clientId: string) => setDrafts(current => current.filter(d => d.client_id !== clientId));

  return { drafts, add, remove };
}
