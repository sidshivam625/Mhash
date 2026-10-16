import { useState } from 'react';
import { Link } from 'react-router-dom';
import { graphApi } from '@/api/graphApi';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useOverview } from '@/hooks/useOverview';
import { useCachedResource } from '@/hooks/useCachedResource';
import { useRequiredIncident } from '@/state/IncidentContext';
import { useSession } from '@/state/SessionContext';
import { GraphCanvas } from './GraphCanvas';

export function GraphExplorerPage() {
  const { incident_key } = useRequiredIncident();
  const overview = useOverview();
  const { role, user } = useSession();
  const [entity, setEntity] = useState('');
  const { data: graph, loading, error } = useCachedResource(
    `graph:${role}:${user?.name ?? ''}:${incident_key}:${entity || 'all'}`,
    signal => graphApi.get(incident_key, entity, signal), 60_000);

  return <div className="stack stack--lg">
    <PageHeader eyebrow="EVIDENCE NETWORK" title="Follow the reports and their sources."
      subtitle="See which reports concern each place, who supplied them, and where observations disagree or may have changed." actions={<Link to="/assistant">Ask the assistant →</Link>} />
    <Panel title="Incident network" subtitle={overview.data?.incident.name ?? incident_key}>
      <div className="stack">
        <div className="assistant-controls"><label htmlFor="network-place">Focus place</label>
          <select id="network-place" className="select" value={entity} onChange={event => setEntity(event.target.value)}>
            <option value="">Whole incident</option>{overview.data?.entities.map(item => <option key={item.entity_key} value={item.entity_key}>{item.name}</option>)}
          </select><span className="hint">A focused view includes nearby linked places.</span></div>
        {loading && <p role="status">{graph ? 'Refreshing the evidence network…' : 'Loading the evidence network…'}</p>}
        {error && <Notice tone={graph ? 'warn' : 'error'}>{error.message}{graph ? ' Showing the last loaded network.' : ''}</Notice>}
        {graph && <GraphCanvas key={`${incident_key}:${entity}`} graph={graph} />}
      </div>
    </Panel>
  </div>;
}
