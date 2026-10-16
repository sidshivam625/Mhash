import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { graphApi } from '@/api/graphApi';
import type { EvidenceGraph } from '@/api/types/graph';
import { Notice } from '@/components/ui/Notice';
import { PageHeader } from '@/components/ui/PageHeader';
import { Panel } from '@/components/ui/Panel';
import { useOverview } from '@/hooks/useOverview';
import { useRequiredIncident } from '@/state/IncidentContext';
import { GraphCanvas } from './GraphCanvas';

export function GraphExplorerPage() {
  const { incident_key } = useRequiredIncident();
  const overview = useOverview();
  const [entity, setEntity] = useState('');
  const [graph, setGraph] = useState<EvidenceGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setGraph(null);
    graphApi.get(incident_key, entity, controller.signal).then(setGraph).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The network could not load.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [incident_key, entity]);

  return <div className="stack stack--lg">
    <PageHeader eyebrow="EVIDENCE NETWORK" title="Follow the reports and their sources."
      subtitle="See which reports concern each place, who supplied them, and where observations disagree or may have changed." actions={<Link to="/assistant">Ask the assistant →</Link>} />
    <Panel title="Incident network" subtitle={overview.data?.incident.name ?? incident_key}>
      <div className="stack">
        <div className="assistant-controls"><label htmlFor="network-place">Focus place</label>
          <select id="network-place" className="select" value={entity} onChange={event => setEntity(event.target.value)}>
            <option value="">Whole incident</option>{overview.data?.entities.map(item => <option key={item.entity_key} value={item.entity_key}>{item.name}</option>)}
          </select><span className="hint">A focused view includes nearby linked places.</span></div>
        {loading && <p role="status">Loading the evidence network…</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {!loading && graph && <GraphCanvas key={`${incident_key}:${entity}`} graph={graph} />}
      </div>
    </Panel>
  </div>;
}
