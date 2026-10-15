import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbort } from '@/api/http';

export interface AsyncState<T> {
  /** Last successful result. Kept while a reload is in flight so screens do not flash empty. */
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Runs `load` whenever `deps` change and exposes the result. A response that arrives after a newer request has
 * started is discarded, and the superseded request is aborted.
 */
export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const controller = new AbortController();
    setState(previous => ({ ...previous, loading: true, error: null }));
    loadRef.current(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ data, error: null, loading: false }); },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setState(previous => ({ ...previous, error: error instanceof Error ? error : new Error(String(error)), loading: false }));
      }
    );
    return () => controller.abort();
    // `deps` is the caller's dependency list by design; `version` re-runs the effect on reload().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);

  const reload = useCallback(() => setVersion(v => v + 1), []);
  return { ...state, reload };
}
