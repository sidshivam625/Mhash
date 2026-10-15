import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { Clock, AlertTriangle, Play, PlusCircle, Eye, ArrowUpRight, CheckCircle2 } from 'lucide-react';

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

  const ageingCount = evidenceList.filter((e) => e.status === 'ageing').length;
  const contestedCount = evidenceList.filter((e) => e.status === 'contested').length;
  const supportedCount = evidenceList.filter((e) => e.status === 'supported').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {/* 1. Incident Workspace Header & Operational Context */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: 'var(--space-3)'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: '11px', color: 'var(--color-text-muted)', marginBottom: '2px' }}>
            <span>Analyst Workspace</span>
            <span>/</span>
            <span style={{ color: 'var(--color-text-secondary)', fontWeight: '500' }}>Geospatial Intelligence Overview</span>
          </div>

          <h1 style={{ fontSize: 'var(--font-size-xl)', fontWeight: '700', color: 'var(--color-text-primary)', margin: 0, letterSpacing: '-0.01em' }}>
            {selectedIncident ? selectedIncident.title : 'Tohoku Coastal Surge'} — Evidence & Provenance Assessment
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-4)', fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
            <span>
              <strong>Region:</strong> {selectedIncident ? selectedIncident.region : 'Sector A Coastal Corridor'}
            </span>
            <span>·</span>
            <span>
              <strong>Hazard Type:</strong> {selectedIncident ? selectedIncident.hazardType : 'Coastal Water Surge'}
            </span>
            <span>·</span>
            <span>
              <strong>Status:</strong> Active Intelligence Assessment
            </span>
            <span>·</span>
            <span>
              <strong>Monitoring Sources:</strong> 14 Ingestion Channels
            </span>
          </div>
        </div>

        {/* Primary Operational Action Buttons */}
        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          <button className="btn btn-sm" onClick={() => onNavigateView('replay')} title="Simulate causal state at earlier cutoff time">
            <Play size={13} style={{ color: 'var(--color-accent-primary)' }} />
            <span>Historical Replay</span>
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => onNavigateView('tasks')}>
            <span>Verification Queue (08)</span>
          </button>
        </div>
      </div>

      {/* 2. Unified Information Quality & Status Strip (Restrained, high-density, no excess cards) */}
      <div
        className="analyst-metrics-bar"
        style={{
          display: 'grid',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-3) var(--space-4)',
          gap: 'var(--space-4)',
          alignItems: 'center'
        }}
      >
        {/* Trust Index Metric (Demo Placeholder) */}
        <div style={{ borderRight: '1px solid var(--color-border)', paddingRight: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontWeight: '500' }}>
              Information Trust Index
            </span>
            <span
              style={{
                fontSize: '9px',
                fontWeight: '600',
                padding: '1px 5px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--color-bg-surface-elevated)',
                color: 'var(--color-text-muted)',
                border: '1px solid var(--color-border)'
              }}
              title="Illustrative demo placeholder — not calibrated model output"
            >
              Demo Placeholder
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '2px' }}>
            <span style={{ fontSize: 'var(--font-size-2xl)', fontWeight: '800', color: 'var(--color-text-primary)', lineHeight: 1 }}>
              84
            </span>
            <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>/ 100</span>
            <span
              style={{
                fontSize: '10px',
                fontWeight: '600',
                padding: '1px 6px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--status-supported-bg)',
                color: 'var(--status-supported-text)',
                marginLeft: '4px'
              }}
            >
              Sample Stable
            </span>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
            * Illustrative model score (not live)
          </div>
        </div>

        {/* Total Evaluated Claims */}
        <div style={{ borderRight: '1px solid var(--color-border)', paddingRight: 'var(--space-3)' }}>
          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>Total Assessed Claims</div>
          <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: '700', color: 'var(--color-text-primary)', marginTop: '2px' }}>
            {evidenceList.length}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-secondary)', marginTop: '1px' }}>
            Across {new Set(evidenceList.map((e) => e.locationScope).filter(Boolean)).size || 1} spatial sectors
          </div>
        </div>

        {/* Needs Reconfirmation (Ageing) */}
        <div style={{ borderRight: '1px solid var(--color-border)', paddingRight: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--status-ageing-text)' }}>
            <Clock size={12} />
            <span>Needs Reconfirmation</span>
          </div>
          <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: '700', color: 'var(--status-ageing-text)', marginTop: '2px' }}>
            {ageingCount.toString().padStart(2, '0')}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '1px' }}>
            Pre-surge observation age
          </div>
        </div>

        {/* Unresolved Conflicts */}
        <div style={{ borderRight: '1px solid var(--color-border)', paddingRight: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--status-contested-text)' }}>
            <AlertTriangle size={12} />
            <span>Contested Claims</span>
          </div>
          <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: '700', color: 'var(--status-contested-text)', marginTop: '2px' }}>
            {contestedCount.toString().padStart(2, '0')}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '1px' }}>
            Conflicting source chains
          </div>
        </div>

        {/* Verified / Consistent Claims */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--status-supported-text)' }}>
            <CheckCircle2 size={12} />
            <span>Supported Claims</span>
          </div>
          <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: '700', color: 'var(--status-supported-text)', marginTop: '2px' }}>
            {supportedCount}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', marginTop: '1px' }}>
            Corroborated by field/SCADA
          </div>
        </div>
      </div>

      {/* 3. Primary Intelligence Workspace: Map-Dominant Grid + Focused Evidence Inspector */}
      <div className="analyst-workspace-grid" style={{ display: 'grid', gap: 'var(--space-4)', alignItems: 'start' }}>
        {/* Left Column: Generous Geospatial Map Viewport + Claims Register */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {/* Geospatial Map Container (Visually dominant with 500px vertical space) */}
          <div
            style={{
              backgroundColor: 'var(--color-bg-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: 'var(--space-3)',
              boxShadow: 'var(--shadow-xs)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
              <div>
                <h2 style={{ fontSize: 'var(--font-size-sm)', fontWeight: '700', color: 'var(--color-text-primary)', margin: 0 }}>
                  Geospatial Evidence Viewport
                </h2>
                <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                  Interactive spatial map of asset claims, flood extents, and telemetry nodes
                </span>
              </div>
              <button
                className="btn btn-sm"
                onClick={() => onNavigateView('evidence')}
                style={{ padding: '3px 8px', fontSize: '11px' }}
              >
                <span>Full Evidence Register</span>
                <ArrowUpRight size={12} />
              </button>
            </div>

            {/* Generous 500px Map Canvas */}
            <IllustrativeMapPanel
              onSelectFeature={(id) => {
                const found = evidenceList.find((e) => e.id === id);
                if (found) setSelectedClaim(found);
              }}
              selectedFeatureId={selectedClaim?.id}
              height="500px"
            />
          </div>

          {/* Quick Evaluated Claims Table (Directly beneath map for seamless spatial correlation) */}
          <div
            style={{
              backgroundColor: 'var(--color-bg-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                padding: 'var(--space-2) var(--space-4)',
                backgroundColor: 'var(--color-bg-card-header)',
                borderBottom: '1px solid var(--color-border-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--color-text-secondary)', letterSpacing: '0.02em' }}>
                Priority Evaluated Claims ({evidenceList.length})
              </span>
              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                Select row to inspect provenance
              </span>
            </div>

            <div className="table-container" style={{ maxHeight: '280px', overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Entity & Monitored Property</th>
                    <th>Asserted Condition</th>
                    <th>Source Channel</th>
                    <th>Observed (UTC)</th>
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
                          <div style={{ fontWeight: '600', color: 'var(--color-text-primary)' }}>{e.entityName}</div>
                          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{e.featureName}</div>
                        </td>
                        <td>
                          <span style={{ fontWeight: '500', color: 'var(--color-text-secondary)' }}>{e.value}</span>
                        </td>
                        <td style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{e.sourceName.split('·')[0]}</td>
                        <td className="mono" style={{ fontSize: '11px', fontVariantNumeric: 'tabular-nums' }}>
                          {new Date(e.observedAt).toUTCString().slice(17, 22)}
                        </td>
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

        {/* Right Column: Evidence Inspector Panel ("Why this assessment?") */}
        <div
          style={{
            backgroundColor: 'var(--color-bg-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            flexDirection: 'column',
            position: 'sticky',
            top: 'calc(var(--header-height) + 16px)'
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: 'var(--space-3) var(--space-4)',
              borderBottom: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg-card-header)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}
          >
            <div>
              <h2 style={{ fontSize: 'var(--font-size-sm)', fontWeight: '700', color: 'var(--color-text-primary)', margin: 0 }}>
                Why this assessment?
              </h2>
              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                Causal reasoning & timestamp provenance
              </span>
            </div>
            {selectedClaim && (
              <StatusBadge status={selectedClaim.status} label={selectedClaim.statusLabel} severity={selectedClaim.severityLevel} size="sm" />
            )}
          </div>

          {/* Inspector Body */}
          <div style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {selectedClaim ? (
              <>
                {/* 1. Target Entity Header */}
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontWeight: '500' }}>
                    Focused Target Entity
                  </div>
                  <div style={{ fontSize: 'var(--font-size-md)', fontWeight: '700', color: 'var(--color-text-primary)', marginTop: '1px' }}>
                    {selectedClaim.entityName}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                    <strong>{selectedClaim.featureName}:</strong> {selectedClaim.value}
                  </div>
                </div>

                {/* 2. Assessment Rationale (Restrained callout, no sci-fi glow) */}
                <div style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: 'var(--space-3)' }}>
                  <div style={{ fontSize: '11px', fontWeight: '600', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                    Assessment Rationale
                  </div>
                  <div
                    style={{
                      padding: 'var(--space-3)',
                      backgroundColor: 'var(--color-bg-surface-subtle)',
                      borderLeft: '3px solid var(--color-accent-primary)',
                      borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
                      fontSize: '12px',
                      lineHeight: '1.5',
                      color: 'var(--color-text-primary)'
                    }}
                  >
                    {selectedClaim.reason}
                  </div>
                </div>

                {/* 3. Strict 3-Timestamp Provenance (Clean tabular comparison) */}
                <div style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: 'var(--space-3)' }}>
                  <div style={{ fontSize: '11px', fontWeight: '600', color: 'var(--color-text-secondary)', marginBottom: '4px' }}>
                    Causal Timestamp Provenance
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      backgroundColor: 'var(--color-bg-surface-subtle)',
                      padding: 'var(--space-2) var(--space-3)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '11px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>1. Observed (Field Reality):</span>
                      <span className="mono" style={{ fontWeight: '600', color: 'var(--color-text-primary)', fontVariantNumeric: 'tabular-nums' }}>
                        {new Date(selectedClaim.observedAt).toUTCString().slice(17, 22)} UTC
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>2. Published by Source:</span>
                      <span className="mono" style={{ color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                        {new Date(selectedClaim.publishedAt).toUTCString().slice(17, 22)} UTC
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>3. Platform Intake Cutoff:</span>
                      <span className="mono" style={{ fontWeight: '600', color: 'var(--color-accent-primary)', fontVariantNumeric: 'tabular-nums' }}>
                        {new Date(selectedClaim.availableAt).toUTCString().slice(17, 22)} UTC
                      </span>
                    </div>
                  </div>
                </div>

                {/* 4. Origin & Channel Attribution */}
                <div style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: 'var(--space-3)', fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Source Channel:</span>
                    <span style={{ color: 'var(--color-text-primary)', fontWeight: '500' }}>{selectedClaim.sourceName}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Origin ID:</span>
                    <span className="mono" style={{ color: 'var(--color-text-secondary)' }}>{selectedClaim.originId}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>Geographic Scope:</span>
                    <span style={{ color: 'var(--color-text-primary)' }}>{selectedClaim.locationScope || 'Sector A'}</span>
                  </div>
                </div>

                {/* 5. Heuristic Quality Indices (Subtle presentation, labelled as demo indicator) */}
                <div style={{ borderTop: '1px solid var(--color-border-subtle)', paddingTop: 'var(--space-3)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span style={{ fontSize: '11px', fontWeight: '600', color: 'var(--color-text-secondary)' }}>
                      Heuristic Indices
                    </span>
                    <span style={{ fontSize: '9px', color: 'var(--color-text-muted)', padding: '0 4px', backgroundColor: 'var(--color-bg-surface-elevated)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-xs)' }}>
                      Demo Indicator
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                    <div
                      style={{
                        padding: '6px var(--space-2)',
                        backgroundColor: 'var(--color-bg-surface-subtle)',
                        borderRadius: 'var(--radius-xs)',
                        border: '1px solid var(--color-border-subtle)'
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>Freshness Index</div>
                      <div className="mono" style={{ fontWeight: '700', fontSize: 'var(--font-size-sm)', color: 'var(--color-text-primary)', marginTop: '2px' }}>
                        {selectedClaim.freshnessIndex ?? 0.42}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '6px var(--space-2)',
                        backgroundColor: 'var(--color-bg-surface-subtle)',
                        borderRadius: 'var(--radius-xs)',
                        border: '1px solid var(--color-border-subtle)'
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>Conflict Score</div>
                      <div className="mono" style={{ fontWeight: '700', fontSize: 'var(--font-size-sm)', color: 'var(--color-text-primary)', marginTop: '2px' }}>
                        {selectedClaim.conflictScore ?? 0.67}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: '9px', color: 'var(--color-text-muted)', marginTop: '3px' }}>
                    * Illustrative values from mock fixture — not calibrated model output.
                  </div>
                </div>

                {/* 6. Contextual Verification Actions */}
                <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-border)' }}>
                  <button
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => onCreateTask(selectedClaim)}
                  >
                    <PlusCircle size={13} />
                    <span>Create Field Target</span>
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => onOpenEvidence(selectedClaim.id)}
                    title="Open full slide-out audit drawer"
                  >
                    <Eye size={13} />
                    <span>Audit Drawer</span>
                  </button>
                </div>
              </>
            ) : (
              <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--font-size-sm)', textAlign: 'center', padding: 'var(--space-8)' }}>
                Select a claim from the map or register to inspect its causal assessment.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
