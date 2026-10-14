import React, { useState, useEffect } from 'react';
import { useIncident } from '../../app/context/IncidentContext';
import { evidenceService } from '../../services/evidenceService';
import { EvidenceRecord } from '../../types/evidence';
import { IllustrativeMapPanel } from '../../components/evidence/IllustrativeMapPanel';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { LoadingSkeleton } from '../../components/ui/LoadingSkeleton';
import { Info, MapPin } from 'lucide-react';

interface AreaStatusPageProps {
  onOpenEvidence: (id: string) => void;
}

export const AreaStatusPage: React.FC<AreaStatusPageProps> = ({ onOpenEvidence }) => {
  const { selectedIncident } = useIncident();
  const [evidenceList, setEvidenceList] = useState<EvidenceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!selectedIncident) return;
    setIsLoading(true);
    evidenceService.getEvidenceByIncident(selectedIncident.id).then((res) => {
      setEvidenceList(res.data);
      setIsLoading(false);
    });
  }, [selectedIncident]);

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <div>
        <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
          General User Workspace · Area Status
        </div>
        <h1 style={{ fontSize: 'var(--font-size-2xl)', marginTop: '4px' }}>Geographic Infrastructure & Asset Status</h1>
        <p style={{ color: 'var(--color-text-secondary)', marginTop: '4px', maxWidth: '780px' }}>
          Browse assets, transit sectors, and facilities. Each status is linked to a specific measured feature and verified observation timestamp.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 1fr)', gap: 'var(--space-5)' }}>
        {/* Map Panel */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Location Map</h2>
              <p className="card-subtitle">Illustrative prototype coordinates</p>
            </div>
          </div>
          <div className="card-body">
            <IllustrativeMapPanel />
          </div>
        </div>

        {/* Asset Cards List */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Tracked Assets ({evidenceList.length})</h2>
              <p className="card-subtitle">Select an asset to view its assessment evidence</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {isLoading ? (
              <LoadingSkeleton rows={4} />
            ) : (
              evidenceList.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onOpenEvidence(item.id)}
                  style={{
                    padding: 'var(--space-3)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', fontSize: 'var(--font-size-sm)' }}>
                      <MapPin size={14} style={{ color: 'var(--color-accent-blue)' }} />
                      <span>{item.entityName}</span>
                    </div>
                    <StatusBadge status={item.status} label={item.statusLabel} severity={item.severityLevel} size="sm" />
                  </div>
                  <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
                    <strong>{item.featureName}:</strong> {item.value}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                    Observed: {new Date(item.observedAt).toUTCString().slice(17, 22)} UTC · Scope: {item.locationScope || 'Regional'}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div
        style={{
          padding: 'var(--space-4)',
          backgroundColor: 'var(--color-bg-surface-subtle)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          gap: 'var(--space-3)',
          alignItems: 'center'
        }}
      >
        <Info size={18} style={{ color: 'var(--color-accent-blue)', flexShrink: 0 }} />
        <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
          <strong>Feature Independence Principle:</strong> A positive report on one property (e.g., shelter capacity open) does not prove that roads connecting to it are passable. Every property maintains independent evidence chains.
        </div>
      </div>
    </div>
  );
};
