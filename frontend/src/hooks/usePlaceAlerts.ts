import { useCallback, useEffect, useState } from 'react';
import type { PublicView } from '@/api/types/public';
import { decideAlerts, type Alert, type Memory } from '@/lib/alerts';
import { readJson, writeJson } from '@/lib/storage';
import { useIncident } from '@/state/IncidentContext';

const MAX_REMEMBERED_ALERTS = 20;

/**
 * Compares each refreshed picture of the pinned places with what this device saw last time and raises alerts only for
 * the narrow set of changes in lib/alerts.ts. Browser notifications are used only if the person granted permission and
 * the page is in the background; otherwise alerts appear in the page.
 */
export function usePlaceAlerts(view: PublicView | null, pins: string[]) {
  const { incident } = useIncident();
  const memoryKey = `signal-alert-memory:${incident?.incident_key ?? 'none'}`;
  const [alerts, setAlerts] = useState<Alert[]>([]);

  useEffect(() => {
    if (!view || pins.length === 0) return;
    const mine = view.items.filter(item => pins.includes(item.entity_key));
    const { alerts: raised, next } = decideAlerts(readJson<Memory>(memoryKey, {}), mine, Date.parse(view.now));
    writeJson(memoryKey, next);
    if (raised.length === 0) return;
    setAlerts(current => [...raised, ...current].slice(0, MAX_REMEMBERED_ALERTS));
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      for (const alert of raised) {
        try { new Notification(alert.title, { body: alert.text, tag: alert.id }); } catch { /* not allowed in this context */ }
      }
    }
  }, [view, pins, memoryKey]);

  const dismiss = useCallback(() => setAlerts([]), []);
  return { alerts, dismiss };
}
