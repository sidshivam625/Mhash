import { workspaceApi } from '@/api/workspaceApi';
import { Badge, type Tone } from '@/components/ui/Badge';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingBlock } from '@/components/ui/LoadingBlock';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useAsync } from '@/hooks/useAsync';
import { formatWhen } from '@/lib/time';
import { useRequiredIncident } from '@/state/IncidentContext';

const HEALTH_TONE: Record<string, Tone> = { ok: 'ok', collector_failing: 'bad', collector_ok_but_observations_stale: 'warn', never_collected: 'neutral', static_archive_no_heartbeat: 'neutral' };

/** A working feed can still be stale: collection status and observation freshness are different signals. */
export function SourcesPage() {
  const { incident_key } = useRequiredIncident();
  const sources = useAsync(signal => workspaceApi.sources(incident_key, signal), [incident_key]);
  const at = (iso: string | null) => (iso ? formatWhen(iso, 'UTC') : 'never');

  return (
    <div className="stack stack--lg">
      <PageHeader eyebrow="SOURCE HEALTH" title="A working feed can still be stale."
        subtitle="Whether a collector is running, and how old its newest observation is, are separate facts." />
      <Panel title="Registered workspace sources" subtitle="Manual channels have no expected heartbeat. Times in UTC.">
        {sources.error ? <ErrorState message={sources.error.message} onRetry={sources.reload} />
          : !sources.data ? <LoadingBlock />
            : <DataTable rows={sources.data} rowKey={s => s.dataset_key} empty={<EmptyState title="No sources">No sources are registered for this incident.</EmptyState>} columns={[
              { header: 'Source', render: s => s.title },
              { header: 'Collection', render: s => s.update_mode.replaceAll('_', ' ') },
              { header: 'Status', render: s => <Badge tone={HEALTH_TONE[s.health ?? ''] ?? 'neutral'} small>{(s.health ?? 'unknown').replaceAll('_', ' ')}</Badge> },
              { header: 'Last successful collection', render: s => at(s.last_success_at) },
              { header: 'Newest observation', render: s => at(s.newest_observation_at) }
            ]} />}
      </Panel>
    </div>
  );
}
