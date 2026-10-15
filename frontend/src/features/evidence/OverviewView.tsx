import type { ReactNode } from 'react';
import type { Overview } from '@/api/types/workspace';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { Notice } from '@/components/ui/Notice';
import { useOverview } from '@/hooks/useOverview';

interface OverviewViewProps {
  /** ISO time for a historical (replay) view; omit for "now". */
  asOf?: string | null;
  children: (overview: Overview, reload: () => void) => ReactNode;
}

/** Fetches the evidence picture and handles loading, errors and the "bounded window" warning once for every page. */
export function OverviewView({ asOf = null, children }: OverviewViewProps) {
  const { data, error, reload } = useOverview(asOf);
  if (!data) return error ? <ErrorState message={error.message} onRetry={reload} /> : <LoadingBlock label="Reading the evidence…" />;
  return (
    <>
      {error && <Notice tone="warn">Could not refresh just now ({error.message}). Showing the last picture we received.</Notice>}
      {data.truncated && <Notice tone="info">Showing a bounded window (up to 1,000 reports and 100 properties). Counts describe what is visible.</Notice>}
      {children(data, reload)}
    </>
  );
}
