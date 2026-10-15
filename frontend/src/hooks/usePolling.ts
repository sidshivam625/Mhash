import { useEffect, useRef } from 'react';

/** Calls `callback` every `everyMs` while `enabled`, and not while the tab is hidden. */
export function usePolling(callback: () => void, everyMs: number, enabled = true): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => { if (!document.hidden) callbackRef.current(); }, everyMs);
    return () => window.clearInterval(id);
  }, [everyMs, enabled]);
}
