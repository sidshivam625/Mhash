// The incident the person is looking at. Remembered on this device. A link carrying `?incident=` (a share card's
// "open the live picture") selects that incident once and then removes the parameter from the address.
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { IncidentSummary } from '@/api/types/workspace';
import { useStoredState } from '@/hooks/useStoredState';
import { useSession } from './SessionContext';

interface IncidentValue {
  incidents: IncidentSummary[];
  /** Null only when this person can see no incidents at all. */
  incident: IncidentSummary | null;
  select: (incidentKey: string) => void;
}

const IncidentContext = createContext<IncidentValue | null>(null);
const STORAGE_KEY = 'signal-incident';

export function IncidentProvider({ children }: { children: ReactNode }) {
  const { bootstrap } = useSession();
  const [stored, setStored] = useStoredState<string | null>(STORAGE_KEY, null);
  const [params, setParams] = useSearchParams();
  const incidents = bootstrap.incidents;

  const requested = params.get('incident');
  useEffect(() => {
    if (!requested) return;
    if (incidents.some(i => i.incident_key === requested)) setStored(requested);
    setParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('incident');
      return next;
    }, { replace: true });
  }, [requested, incidents, setStored, setParams]);

  const incident = useMemo(
    () => incidents.find(i => i.incident_key === (requested ?? stored)) ?? incidents.find(i => i.incident_key === stored) ?? incidents[0] ?? null,
    [incidents, stored, requested]
  );
  const select = useCallback((key: string) => setStored(key), [setStored]);
  const value = useMemo(() => ({ incidents, incident, select }), [incidents, incident, select]);

  return <IncidentContext.Provider value={value}>{children}</IncidentContext.Provider>;
}

export function useIncident(): IncidentValue {
  const context = useContext(IncidentContext);
  if (!context) throw new Error('useIncident must be used inside <IncidentProvider>.');
  return context;
}

/** For screens that cannot render without an incident; the shell shows an empty state before they mount. */
export function useRequiredIncident(): IncidentSummary {
  const { incident } = useIncident();
  if (!incident) throw new Error('No incident is selected.');
  return incident;
}
