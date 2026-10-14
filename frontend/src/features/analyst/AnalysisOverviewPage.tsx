import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { MetricCard } from '../../components/ui/MetricCard';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { Layers, Clock, AlertTriangle, Radio, Play, PlusCircle, Activity, Eye, ArrowUpRight } from 'lucide-react';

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
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      {/* Top Header with Trust Health & Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <div style={{ fontSize: 'var(--font-size-2xs)', fontWeight: 'var(--font-weight-black)', color: 'var(--color-accent-primary)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
            ANALYST COMMAND CENTER · EVIDENCE ASSESSMENT
          </div>
          <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '2px', color: 'var(--color-text-primary)' }}>
            Spatial Intelligence & Provenance Dashboard
          </h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--font-size-sm)', marginTop: '2px', maxWidth: '820px' }}>
            Audit source independence, condition decay, and conflicting observation chains. Map-anchored assessment for emergency decision support.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button className="btn" onClick={() => onNavigateView('replay')}>
            <Play size={14} style={{ color: 'var(--color-accent-primary)' }} />
            <span>Historical Replay</span>
          </button>
          <button className="btn btn-primary" onClick={() => onNavigateView('tasks')}>
            <span>Verification Queue (08)</span>
          </button>
        </div>
      </div>

      {/* Metrics Row (Inspired by Reference C: Incident Health Gauge + Threat Metrics) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 'var(--space-3)' }}>
        {/* Trust Health Score Card */}
        <div
          className="card"
          style={{
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            borderLeft: '4px solid var(--color-accent-primary)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-text-secondary)' }}>
              Information Trust Index
            </span>
            <Activity size={16} style={{ color: 'var(--color-accent-primary)' }} />
          </div>
          <div style={{ marginTop: 'var(--space-2)' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
              <span style={{ fontSize: 'var(--font-size-2xl)', fontWeight: 'var(--font-weight-black)', color: 'var(--color-text-primary)' }}>
                84
              </span>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>/ 100</span>
              <span style={{ fontSize: '10px', fontWeight: 'bold', padding: '1px 6px', borderRadius: '4px', backgroundColor: 'var(--status-supported-bg)', color: 'var(--status-supported-text)' }}>
                STABLE
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
              Heuristic trust score · 4 active origin groups
            </div>
          </div>
        </div>

        <MetricCard label="Claims Assessed" value="128" subtext="Incident Evidence Register" icon={Layers} accentColor="#0284c7" />
        <MetricCard label="Needs Reconfirmation" value="06" subtext="Pre-surge condition flag" icon={Clock} accentColor="#f59e0b" iconBgColor="rgba(245, 158, 11, 0.15)" />
        <MetricCard label="Unresolved Conflicts" value="02" subtext="Comparable claim disputes" icon={AlertTriangle} accentColor="#ef4444" iconBgColor="rgba(239, 68, 68, 0.15)" />
        <MetricCard label="Source Feed Delay" value="01" subtext="SCADA heartbeat overdue" icon={Radio} accentColor="#8b5cf6" iconBgColor="rgba(139, 92, 246, 0.15)" />
      </div>

      {/* Main Command Grid: Geospatial Map + Selected Claim Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(380px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Tactical Map & Claim Register Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Geospatial Evidence Map</h2>
              <p className="card-subtitle">Select any pin or register row below to load provenance breakdown</p>
            </div>
            <button className="btn btn-sm" onClick={() => onNavigateView('evidence')}>
              <span>Full Register</span>
              <ArrowUpRight size={13} />
            </button>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', padding: 'var(--space-4)' }}>
            <IllustrativeMapPanel
              onSelectFeature={(id) => {
                const found = evidenceList.find((e) => e.id === id);
                if (found) setSelectedClaim(found);
              }}
              selectedFeatureId={selectedClaim?.id}
              height="380px"
            />

            {/* Quick Claims Table */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
                <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-text-muted)' }}>
                  Priority Evaluated Claims ({evidenceList.length})
                </span>
                <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Click to inspect provenance</span>
              </div>
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Entity & Property</th>
                      <th>Asserted Condition</th>
                      <th>Source Channel</th>
                      <th>Observed UTC</th>
                      <th>Assessment State</th>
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
                            backgroundColor: isSelected ? 'var(--color-accent-primary-subtle)' : undefined
                          }}
                        >
                          <td>
                            <div style={{ fontWeight: 'bold', color: 'var(--color-text-primary)' }}>{e.entityName}</div>
                            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{e.featureName}</div>
                          </td>
                          <td>
                            <span style={{ fontWeight: '500' }}>{e.value}</span>
                          </td>
                          <td style={{ fontSize: '11px' }}>{e.sourceName.split('·')[0]}</td>
                          <td className="mono" style={{ fontSize: '11px' }}>{new Date(e.observedAt).toUTCString().slice(17, 22)}</td>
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
        </div>

        {/* Selected Claim "Why this assessment?" Inspector Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Why this assessment?</h2>
              <p className="card-subtitle">Causal reasoning & timestamp provenance</p>
            </div>
            {selectedClaim && (
              <StatusBadge status={selectedClaim.status} label={selectedClaim.statusLabel} severity={selectedClaim.severityLevel} size="sm" />
            )}
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', flex: 1 }}>
            {selectedClaim ? (
              <>
                {/* Target Summary */}
                <div style={{ padding: 'var(--space-3)', backgroundColor: 'var(--color-bg-surface-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
                  <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Selected Target Entity</div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)', color: 'var(--color-text-primary)', marginTop: '2px' }}>
                    {selectedClaim.entityName}
                  </div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    <strong>{selectedClaim.featureName}:</strong> {selectedClaim.value}
                  </div>
                </div>

                {/* System Reasoning */}
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px', color: 'var(--color-text-primary)' }}>
                    Assessment Rationale:
                  </div>
                  <div
                    style={{
                      padding: 'var(--space-3)',
                      backgroundColor: 'var(--color-accent-primary-subtle)',
                      borderLeft: '3px solid var(--color-accent-primary)',
                      borderRadius: '0 var(--radius-md) var(--radius-md) 0',
                      fontSize: 'var(--font-size-xs)',
                      lineHeight: '1.6',
                      color: 'var(--color-text-primary)'
                    }}
                  >
                    {selectedClaim.reason}
                  </div>
                </div>

                {/* Strict Timestamp Provenance */}
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px', color: 'var(--color-text-primary)' }}>
                    Timestamp Provenance:
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', backgroundColor: 'var(--color-bg-surface-subtle)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', fontSize: '11px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>1. Observed (Physical Time):</span>
                      <span className="mono" style={{ fontWeight: 'bold' }}>{new Date(selectedClaim.observedAt).toUTCString().slice(17, 22)} UTC</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>2. Published by Source:</span>
                      <span className="mono">{new Date(selectedClaim.publishedAt).toUTCString().slice(17, 22)} UTC</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>3. Available to Platform:</span>
                      <span className="mono" style={{ color: 'var(--color-accent-primary)', fontWeight: 'bold' }}>
                        {new Date(selectedClaim.availableAt).toUTCString().slice(17, 22)} UTC
                      </span>
                    </div>
                  </div>
                </div>

                {/* Origin Group & Producer */}
                <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '3px', color: 'var(--color-text-secondary)' }}>
                  <div><strong>Source Channel:</strong> {selectedClaim.sourceName}</div>
                  <div><strong>Origin Group ID:</strong> <span className="mono" style={{ backgroundColor: 'var(--color-bg-surface-elevated)', padding: '1px 5px', borderRadius: '3px', border: '1px solid var(--color-border)' }}>{selectedClaim.originId}</span></div>
                  <div><strong>Geographic Scope:</strong> {selectedClaim.locationScope || 'Regional'}</div>
                </div>

                {/* Analytical Heuristics */}
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '4px', color: 'var(--color-text-primary)' }}>
                    Analytical Metrics:
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                    <div style={{ padding: 'var(--space-2) var(--space-3)', backgroundColor: 'var(--color-bg-surface-subtle)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                      <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>Freshness Index</div>
                      <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)' }}>{selectedClaim.freshnessIndex ?? 0.42}</div>
                    </div>
                    <div style={{ padding: 'var(--space-2) var(--space-3)', backgroundColor: 'var(--color-bg-surface-subtle)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                      <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>Conflict Score</div>
                      <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-md)' }}>{selectedClaim.conflictScore ?? 0.67}</div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'auto', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-border)' }}>
                  <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => onCreateTask(selectedClaim)}>
                    <PlusCircle size={14} />
                    <span>Create Verification Task</span>
                  </button>
                  <button className="btn btn-sm" onClick={() => onOpenEvidence(selectedClaim.id)}>
                    <Eye size={13} />
                    <span>Open Drawer</span>
                  </button>
                </div>
              </>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--font-size-sm)', textAlign: 'center', padding: 'var(--space-8)' }}>
                Select a claim on the left to inspect its assessment rationale.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
