import { useCallback } from 'react';
import { useStoredState } from './useStoredState';
import { useIncident } from '@/state/IncidentContext';

/**
 * "My places": the places a person follows. Stored on this device only, per incident. The server never receives the
 * list except as the body of a status check, and never stores it.
 */
export function usePinnedPlaces(limit: number) {
  const { incident } = useIncident();
  const [pins, setPins] = useStoredState<string[]>(`signal-places:${incident?.incident_key ?? 'none'}`, []);

  const pin = useCallback((entityKey: string) => setPins(current => (current.includes(entityKey) ? current : [...current, entityKey].slice(0, limit))), [setPins, limit]);
  const unpin = useCallback((entityKey: string) => setPins(current => current.filter(k => k !== entityKey)), [setPins]);
  return { pins, pin, unpin, isPinned: (entityKey: string) => pins.includes(entityKey), atLimit: pins.length >= limit };
}
