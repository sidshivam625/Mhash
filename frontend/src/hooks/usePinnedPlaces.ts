import { useCallback } from 'react';
import { useStoredState } from './useStoredState';
import { useIncident } from '@/state/IncidentContext';

/**
 * "My places": the places a person follows. Stored on this device only, per incident. Selected place IDs are sent
 * in the changes request to scope the server's comparison; the server does not persist the follow list.
 */
export function usePinnedPlaces(limit: number) {
  const { incident } = useIncident();
  const [pins, setPins] = useStoredState<string[]>(`signal-places:${incident?.incident_key ?? 'none'}`, []);

  const pin = useCallback((entityKey: string) => setPins(current => (current.includes(entityKey) ? current : [...current, entityKey].slice(0, limit))), [setPins, limit]);
  const unpin = useCallback((entityKey: string) => setPins(current => current.filter(k => k !== entityKey)), [setPins]);
  return { pins, pin, unpin, isPinned: (entityKey: string) => pins.includes(entityKey), atLimit: pins.length >= limit };
}
