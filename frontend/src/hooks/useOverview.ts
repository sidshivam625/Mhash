import { workspaceApi } from '@/api/workspaceApi';
import { useIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { useCachedResource } from './useCachedResource';

const REFRESH_MS = 60_000;

/**
 * The evidence picture for the selected incident. Without `asOf` it is "now" and refreshes by itself; with `asOf`
 * (analyst replay) it is a fixed historical view and does not poll.
 */
export function useOverview(asOf: string | null = null) {
  const { incident } = useIncident();
  const { role, user } = useSession();
  const key = incident?.incident_key ?? '';
  return useCachedResource(`overview:${role}:${user?.name ?? ''}:${key}:${asOf ?? 'current'}`,
    signal => workspaceApi.overview(key, asOf, signal), asOf === null ? REFRESH_MS : null,
    asOf === null ? 300_000 : 86_400_000);
}
