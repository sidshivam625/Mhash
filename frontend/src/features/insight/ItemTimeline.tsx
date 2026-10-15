import { workspaceApi } from '@/api/workspaceApi';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { useAsync } from '@/hooks/useAsync';
import { useRequiredIncident } from '@/state/IncidentContext';
import { SourceTimeline } from './SourceTimeline';

/** Loads and draws the multi-source timeline for one place-and-property. Analysts only (the server enforces it). */
export function ItemTimeline({ item, asOf = null }: { item: { entity_key: string; variable_key: string; scope_key: string }; asOf?: string | null }) {
  const { incident_key } = useRequiredIncident();
  const timeline = useAsync(signal => workspaceApi.sourceTimeline(incident_key, item, asOf, signal),
    [incident_key, item.entity_key, item.variable_key, item.scope_key, asOf]);
  if (timeline.error) return <ErrorState title="No timeline for this item" message={timeline.error.message} onRetry={timeline.reload} />;
  if (!timeline.data) return <LoadingBlock label="Drawing the timeline…" />;
  return <SourceTimeline timeline={timeline.data} />;
}
