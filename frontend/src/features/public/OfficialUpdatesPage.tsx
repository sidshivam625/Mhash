import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { Search, Filter } from 'lucide-react';

interface OfficialUpdatesPageProps {
  onOpenEvidence: (id: string) => void;
}

export const OfficialUpdatesPage: React.FC<OfficialUpdatesPageProps> = ({ onOpenEvidence }) => {
  const { selectedIncidentId } = useIncident();
  const [evidenceList, setEvidenceList] = useState<EvidenceRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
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
      e.featureName.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' || e.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div>
        <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          General User Workspace · Official Updates
        </div>
        <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Authoritative Records & Claims Register</h1>
        <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
          Inspect official bulletins, sensor telemetry, and facility reports. Distinguishes physical observation time from publication and platform ingestion time.
        </p>
      </div>

      {/* Filter and Search Bar */}
      <div className="card" style={{ padding: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '10px', color: 'var(--color-text-muted)' }} />
            <input
              type="text"
              placeholder="Search by entity, source or property..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="form-input"
              style={{ paddingLeft: '36px' }}
              aria-label="Search official updates"
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Filter size={16} style={{ color: 'var(--color-text-muted)' }} />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="form-select"
              style={{ width: 'auto' }}
              aria-label="Filter updates by status"
            >
              <option value="all">All Evidence States</option>
              <option value="supported">Recently Supported</option>
              <option value="ageing">Needs Reconfirmation</option>
              <option value="contested">Contested / Discrepancy</option>
              <option value="delayed">Update Delayed</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Claims & Reports ({filtered.length})</h2>
            <p className="card-subtitle">Click any row to open the full explanation drawer</p>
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
                  <th>Source / Origin Reference</th>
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
                      <div style={{ fontWeight: 'var(--font-weight-bold)', color: 'var(--color-navy-900)' }}>
                        {item.entityName}
                      </div>
                      <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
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
                    <td className="mono" style={{ color: 'var(--color-accent-teal)', fontWeight: '500' }}>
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
                      No records match the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
