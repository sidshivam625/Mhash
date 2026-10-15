import { useCallback, useEffect, useState } from 'react';
import { readJson, writeJson } from '@/lib/storage';

/**
 * useState that survives reloads, stored on this device only. Changing `key` (for example when the person switches
 * incident) loads that key's value.
 */
export function useStoredState<T>(key: string, initial: T): [T, (next: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readJson(key, initial));
  useEffect(() => { setValue(readJson(key, initial)); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps

  const update = useCallback((next: T | ((current: T) => T)) => {
    setValue(current => {
      const resolved = typeof next === 'function' ? (next as (c: T) => T)(current) : next;
      writeJson(key, resolved);
      return resolved;
    });
  }, [key]);
  return [value, update];
}
