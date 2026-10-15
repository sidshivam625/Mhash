import { workspaceApi } from '@/api/workspaceApi';
import { useIncident } from '@/state/IncidentContext';
import { useAsync } from './useAsync';
import { usePolling } from './usePolling';

const REFRESH_MS = 60_000;

/**
 * The evidence picture for the selected incident. Without `asOf` it is "now" and refreshes by itself; with `asOf`
 * (analyst replay) it is a fixed historical view and does not poll.
 */
export function useOverview(asOf: string | null = null) {
  const { incident } = useIncident();
  const key = incident?.incident_key ?? '';
  const state = useAsync(signal => workspaceApi.overview(key, asOf, signal), [key, asOf]);
  usePolling(state.reload, REFRESH_MS, asOf === null);
  return state;
}
