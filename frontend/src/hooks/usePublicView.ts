import { useEffect } from 'react';
import { publicApi } from '@/api/publicApi';
import { nextStaleAt } from '@/lib/alerts';
import { useIncident } from '@/state/IncidentContext';
import { useAsync } from './useAsync';
import { usePolling } from './usePolling';

const DEFAULT_REFRESH_MS = 120_000;
const AFTER_CROSSING_MS = 2_000;

/**
 * The public picture (items, places, time zone). Re-fetches on the server's suggested interval, and also exactly when
 * the next item is due to cross its freshness limit, so "Out of date" appears when it becomes true, not minutes later.
 */
export function usePublicView() {
  const { incident } = useIncident();
  const key = incident?.incident_key ?? '';
  const state = useAsync(signal => publicApi.view(key, signal), [key]);
  const { data, reload } = state;

  usePolling(reload, (data?.features.refresh_seconds ?? DEFAULT_REFRESH_MS / 1000) * 1000);

  useEffect(() => {
    if (!data) return;
    const upcoming = nextStaleAt(data.items, Date.now());
    if (upcoming === null) return;
    const timer = window.setTimeout(reload, Math.max(AFTER_CROSSING_MS, upcoming - Date.now() + AFTER_CROSSING_MS));
    return () => window.clearTimeout(timer);
  }, [data, reload]);

  return state;
}
