import { useCallback } from 'react';
import { useStoredState } from './useStoredState';
import { useIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';

export interface SentObservation {
  client_id: string;
  claim_id: number | null;
  entity_key: string;
  variable_key: string;
  value: string | number;
  observed_at: string | null;
  sent_at: string;
}

const MAX_REMEMBERED = 200;

/**
 * What this device has sent. The server has no "my submissions" query (reports are anonymous evidence once received),
 * so the device remembers the claim ids it was given and looks their review state up in the shared evidence.
 */
export function useSentLog() {
  const { incident } = useIncident();
  const { user } = useSession();
  const [sent, setSent] = useStoredState<SentObservation[]>(`signal-sent:${incident?.incident_key ?? 'none'}:${user?.name ?? 'anon'}`, []);
  const record = useCallback((entry: SentObservation) => setSent(current => [entry, ...current.filter(s => s.client_id !== entry.client_id)].slice(0, MAX_REMEMBERED)), [setSent]);
  return { sent, record };
}
