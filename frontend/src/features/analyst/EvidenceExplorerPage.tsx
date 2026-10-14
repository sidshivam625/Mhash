import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { Search, Clock } from 'lucide-react';

interface EvidenceExplorerPageProps {
  onOpenEvidence: (id: string) => void;
  onNavigateView: (view: string) => void;
}

export const EvidenceExplorerPage: React.FC<EvidenceExplorerPageProps> = ({ onOpenEvidence, onNavigateView }) => {
  const { selectedIncidentId } = useIncident();
  const [evidenceList, setEvidenceList] = useState<EvidenceRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceTypeFilter, setSourceTypeFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    evidenceService.getEvidenceByIncident(selectedIncidentId).then((res) => {
      setEvidenceList(res.data);
      setIsLoading(false);
    });
  }, [selectedIncidentId]);

  const filtered = evidenceList.filter((e) => {
    const matchesSearch =
      e.entityName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.sourceName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.featureName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.originId.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' || e.status === statusFilter;
    const matchesSource = sourceTypeFilter === 'all' || e.flags.includes(sourceTypeFilter);
    return matchesSearch && matchesStatus && matchesSource;
  });

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Analyst Workspace · Evidence Explorer
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Claim Register & Provenance Explorer</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Compare reports strictly after matching entity, property, geographic scope, and validity interval. Preserve origins so reproduced copies are not counted as independent corroboration.
          </p>
        </div>

        <button className="btn" onClick={() => onNavigateView('replay')}>
          <Clock size={14} />
          <span>Historical Replay</span>
        </button>
      </div>

      {/* Filter Row */}
      <div className="card" style={{ padding: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: '260px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '10px', color: 'var(--color-text-muted)' }} />
            <input
              type="text"
              placeholder="Search entity, property, source, or origin ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="form-input"
              style={{ paddingLeft: '36px' }}
              aria-label="Filter evidence register"
            />
          </div>

          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="form-select"
              style={{ width: 'auto' }}
              aria-label="Filter by assessment state"
            >
              <option value="all">All Assessment States</option>
              <option value="supported">Supported</option>
              <option value="ageing">Needs Reconfirmation</option>
              <option value="contested">Contested / Conflict</option>
              <option value="delayed">Update Delayed</option>
            </select>

            <select
              value={sourceTypeFilter}
              onChange={(e) => setSourceTypeFilter(e.target.value)}
              className="form-select"
              style={{ width: 'auto' }}
              aria-label="Filter by source type"
            >
              <option value="all">All Source Channels</option>
              <option value="direct_count">Direct Count / Human</option>
              <option value="automated_sensor">Sensor / Telemetry</option>
              <option value="pre_condition_change">Pre-Condition Change</option>
            </select>
          </div>
        </div>
      </div>

      {/* Register Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Registered Claims ({filtered.length})</h2>
            <p className="card-subtitle">Click any record to inspect origin, timestamp semantics, and causal chain</p>
          </div>
        </div>
        <div className="table-container">
          {isLoading ? (
            <div style={{ padding: 'var(--space-5)' }}>
              <LoadingSkeleton rows={4} />
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Entity & Property</th>
                  <th>Asserted Value</th>
                  <th>Source & Origin Group</th>
                  <th>Observed At (UTC)</th>
                  <th>Available At (UTC)</th>
                  <th>Assessment Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onOpenEvidence(item.id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <div style={{ fontWeight: 'bold', color: 'var(--color-navy-900)' }}>
                        {item.entityName}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                        {item.featureName}
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: '500' }}>{item.value}</span>
                    </td>
                    <td>
                      <div>{item.sourceName}</div>
                      <div className="mono" style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
                        {item.originId}
                      </div>
                    </td>
                    <td className="mono">{new Date(item.observedAt).toUTCString().slice(17, 22)}</td>
                    <td className="mono" style={{ color: 'var(--color-accent-teal)', fontWeight: 'bold' }}>
                      {new Date(item.availableAt).toUTCString().slice(17, 22)}
                    </td>
                    <td>
                      <StatusBadge status={item.status} label={item.statusLabel} severity={item.severityLevel} />
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--color-text-muted)' }}>
                      No claims match the filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Explanatory Timeline Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Temporal Integrity Rules</h2>
            <p className="card-subtitle">Why observed, published, and received timestamps are kept distinct</p>
          </div>
        </div>
        <div className="card-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--space-4)' }}>
            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                1. observed_at (Physical Time)
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                When the condition existed in the physical world. Crucial for determining if an observation preceded an earthquake, surge, or levee failure.
              </p>
            </div>

            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                2. published_at (Source Release)
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                When the agency or producer issued the report. Useful for detecting editorial delays and bulletin publication cadence.
              </p>
            </div>

            <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                3. available_at (Ingestion Cutoff)
              </div>
              <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                When SIGNAL could first use the data. In historical replay, models and algorithms are strictly forbidden from seeing evidence before this timestamp.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
