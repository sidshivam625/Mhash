import React, { useState, useEffect } from 'react';
import { sourceService } from '../../services/sourceService';
import { SourceRegistryItem } from '../../types/source';
import { MetricCard } from '../../components/ui/MetricCard';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { CheckCircle2, Clock, Layers, Radio, AlertCircle } from 'lucide-react';

export const SourceHealthPage: React.FC = () => {
  const [sources, setSources] = useState<SourceRegistryItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    sourceService.getSources().then((res) => {
      setSources(res.data);
      setIsLoading(false);
    });
  }, []);

  const filtered = sources.filter(
    (s) =>
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.originGroup.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.type.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div>
        <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          Analyst Workspace · Source Health & Provenance
        </div>
        <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Source Registry & Ingestion Health</h1>
        <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
          Monitor collector connectivity, upstream release cadence, and copy lineages. A successful collector fetch does not imply fresh physical observations.
        </p>
      </div>

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
        <MetricCard label="Registered Sources" value={sources.length} subtext="Ingestion adapters" icon={Radio} accentColor="#1d6fa5" />
        <MetricCard label="Healthy Collectors" value={sources.filter((s) => s.collectorHealth === 'healthy').length} subtext="Successful polling pings" icon={CheckCircle2} accentColor="#14766f" iconBgColor="#e6f7f3" />
        <MetricCard label="Overdue Observations" value={sources.filter((s) => s.isObservationOverdue).length} subtext="Agency cadence delayed" icon={Clock} accentColor="#a9670a" iconBgColor="#fff4dc" />
        <MetricCard label="Origin Lineage Groups" value="04" subtext="Primary vs reproduced copies" icon={Layers} accentColor="#6b21a8" iconBgColor="#f3e8ff" />
      </div>

      {/* Source Register Table Card */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Source Ingestion Registry ({filtered.length})</h2>
            <p className="card-subtitle">Collector contact status is decoupled from observation freshness</p>
          </div>
          <div style={{ width: '240px' }}>
            <input
              type="text"
              placeholder="Search source or origin..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="form-input"
              style={{ fontSize: 'var(--font-size-xs)' }}
              aria-label="Filter source registry"
            />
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
                  <th>Producer / Source Name</th>
                  <th>Channel Type</th>
                  <th>Collector Health (Network)</th>
                  <th>Observation Freshness (Data)</th>
                  <th>Known Dependency / Origin Group</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const healthBg = s.collectorHealth === 'healthy' ? '#e6f7f3' : '#fff4dc';
                  const healthText = s.collectorHealth === 'healthy' ? '#0e625c' : '#8c5306';

                  return (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 'bold', color: 'var(--color-navy-900)' }}>{s.name}</div>
                        <div className="mono" style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
                          {s.id}
                        </div>
                      </td>
                      <td>
                        <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: '500' }}>{s.type}</span>
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-full)',
                            backgroundColor: healthBg,
                            color: healthText,
                            fontSize: 'var(--font-size-xs)',
                            fontWeight: 'bold'
                          }}
                        >
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'currentColor' }} />
                          {s.collectorHealth === 'healthy' ? 'Collector Active' : 'Degraded Ping'}
                        </span>
                      </td>
                      <td>
                        <div>
                          {s.isObservationOverdue ? (
                            <span style={{ color: '#a9670a', fontWeight: 'bold' }}>Update Overdue ({s.observationAge})</span>
                          ) : (
                            <span style={{ color: '#14766f' }}>Cadence Normal ({s.observationAge})</span>
                          )}
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
                          Latest: {new Date(s.latestObservationAt).toUTCString().slice(17, 22)} UTC
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: 'var(--font-size-xs)' }}>{s.originGroup}</div>
                        {s.upstreamDependency && (
                          <div style={{ fontSize: '10px', color: '#a9670a', marginTop: '2px' }}>
                            Republishes: {s.upstreamDependency}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Advisory Card */}
      <div
        style={{
          padding: 'var(--space-4)',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: 'var(--radius-md)',
          color: '#1e40af',
          fontSize: 'var(--font-size-xs)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <AlertCircle size={20} style={{ flexShrink: 0 }} />
        <div>
          <strong>Do Not Confuse Source Authority With Ground-Truth Correctness:</strong> Official bulletins hold statutory authority for emergency instructions, but measured environmental claims (e.g. river depth, road passability) still decay over time and require independent property-specific evidence.
        </div>
      </div>
    </div>
  );
};
