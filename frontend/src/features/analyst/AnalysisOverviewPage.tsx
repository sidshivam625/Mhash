import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { MetricCard } from '../../components/ui/MetricCard';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { Layers, Clock, AlertTriangle, Radio, Play, PlusCircle } from 'lucide-react';

interface AnalysisOverviewPageProps {
  onNavigateView: (view: string) => void;
  onOpenEvidence: (id: string) => void;
  onCreateTask: (evidence: EvidenceRecord) => void;
}

export const AnalysisOverviewPage: React.FC<AnalysisOverviewPageProps> = ({
  onNavigateView,
  onOpenEvidence,
  onCreateTask
}) => {
  const { selectedIncident } = useIncident();
  const [evidenceList, setEvidenceList] = useState<EvidenceRecord[]>([]);
  const [selectedClaim, setSelectedClaim] = useState<EvidenceRecord | null>(null);

  useEffect(() => {
    if (!selectedIncident) return;
    evidenceService.getEvidenceByIncident(selectedIncident.id).then((res) => {
      setEvidenceList(res.data);
      if (res.data.length > 0) {
        setSelectedClaim(res.data[0]);
      }
    });
  }, [selectedIncident]);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Analyst Workspace · Evidence Assessment
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Analysis Overview & Provenance Landscape</h1>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
            Inspect how source independence, observation decay, and changing conditions affect assessment states.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button className="btn" onClick={() => onNavigateView('replay')}>
            <Play size={14} />
            <span>Open Replay</span>
          </button>
          <button className="btn btn-primary" onClick={() => onNavigateView('tasks')}>
            <span>Verification Queue</span>
          </button>
        </div>
      </div>

      {/* Model Status Notice */}
      <div
        style={{
          padding: 'var(--space-3) var(--space-4)',
          backgroundColor: '#f8fafc',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--color-text-secondary)',
          fontSize: 'var(--font-size-xs)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <span style={{ fontSize: '16px' }}>ⓘ</span>
        <div>
          <strong>Model Output: Illustrative Demo Data.</strong> Freshness and conflict scores below are heuristic UI values. Real API endpoints must specify model version, evidence cutoff timestamp, and calibration datasets.
        </div>
      </div>

      {/* Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)' }}>
        <MetricCard label="Claims Assessed" value="128" subtext="Incident evidence snapshot" icon={Layers} accentColor="#1d6fa5" />
        <MetricCard label="Needs Reconfirmation" value="06" subtext="Rule & model flags" icon={Clock} accentColor="#a9670a" iconBgColor="#fff4dc" />
        <MetricCard label="Unresolved Conflicts" value="02" subtext="Comparable claims only" icon={AlertTriangle} accentColor="#ba3f48" iconBgColor="#ffeaeb" />
        <MetricCard label="Source Feeds Delayed" value="01" subtext="Latest observation overdue" icon={Radio} accentColor="#6b21a8" iconBgColor="#f3e8ff" />
      </div>

      {/* Main Grid: Priority Claims & Why Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(360px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Priority Claims Table */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Priority Claims Landscape</h2>
              <p className="card-subtitle">Select any claim row to load reasoning in the inspector</p>
            </div>
            <button className="btn btn-sm" onClick={() => onNavigateView('evidence')}>
              Full Register
            </button>
          </div>
          <div className="card-body">
            <IllustrativeMapPanel />

            <div style={{ marginTop: 'var(--space-4)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Claim / Entity</th>
                    <th>Source Group</th>
                    <th>Observation Age</th>
                    <th>Assessment</th>
                  </tr>
                </thead>
                <tbody>
                  {evidenceList.map((e) => {
                    const isSelected = selectedClaim?.id === e.id;
                    return (
                      <tr
                        key={e.id}
                        onClick={() => setSelectedClaim(e)}
                        style={{
                          cursor: 'pointer',
                          backgroundColor: isSelected ? 'var(--color-accent-blue-subtle)' : undefined
                        }}
                      >
                        <td>
                          <div style={{ fontWeight: 'bold' }}>{e.entityName}</div>
                          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{e.featureName}: {e.value}</div>
                        </td>
                        <td style={{ fontSize: '12px' }}>{e.sourceName.split('·')[0]}</td>
                        <td style={{ fontSize: '12px' }}>{new Date(e.observedAt).toUTCString().slice(17, 22)} UTC</td>
                        <td>
                          <StatusBadge status={e.status} label={e.statusLabel} severity={e.severityLevel} size="sm" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Selected Claim Why Inspector */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Why this assessment?</h2>
              <p className="card-subtitle">Active claim evaluation breakdown</p>
            </div>
            {selectedClaim && (
              <StatusBadge status={selectedClaim.status} label={selectedClaim.statusLabel} severity={selectedClaim.severityLevel} size="sm" />
            )}
          </div>
          <div className="card-body">
            {selectedClaim ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-bg-surface-muted)', borderRadius: 'var(--radius-md)' }}>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Selected Entity:</div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)' }}>{selectedClaim.entityName}</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                    {selectedClaim.featureName} · {selectedClaim.value}
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px' }}>System Reasoning:</div>
                  <div
                    style={{
                      padding: 'var(--space-3)',
                      backgroundColor: 'var(--color-accent-blue-subtle)',
                      borderLeft: '4px solid var(--color-accent-blue)',
                      borderRadius: '0 var(--radius-md) var(--radius-md) 0',
                      fontSize: 'var(--font-size-sm)',
                      lineHeight: 'var(--line-height-relaxed)'
                    }}
                  >
                    {selectedClaim.reason}
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px' }}>Time & Provenance:</div>
                  <div style={{ fontSize: 'var(--font-size-xs)', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <div><strong>Producer:</strong> {selectedClaim.sourceName}</div>
                    <div><strong>Origin Reference:</strong> <span className="mono">{selectedClaim.originId}</span></div>
                    <div><strong>Observed:</strong> {new Date(selectedClaim.observedAt).toUTCString().slice(17, 22)} UTC</div>
                    <div><strong>Available to System:</strong> {new Date(selectedClaim.availableAt).toUTCString().slice(17, 22)} UTC</div>
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px' }}>Evaluation Indices:</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                    <div style={{ padding: 'var(--space-2) var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Freshness Index</div>
                      <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)' }}>{selectedClaim.freshnessIndex ?? 0.42}</div>
                    </div>
                    <div style={{ padding: 'var(--space-2) var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Conflict Score</div>
                      <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)' }}>{selectedClaim.conflictScore ?? 0.67}</div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
                  <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => onCreateTask(selectedClaim)}>
                    <PlusCircle size={14} />
                    <span>Create Verification Task</span>
                  </button>
                  <button className="btn btn-sm" onClick={() => onOpenEvidence(selectedClaim.id)}>
                    Inspect Drawer
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--font-size-sm)', textAlign: 'center', padding: 'var(--space-6)' }}>
                Select a claim on the left to inspect its assessment rationale.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
