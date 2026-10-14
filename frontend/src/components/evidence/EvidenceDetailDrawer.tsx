import React from 'react';
import { EvidenceRecord } from '../../types/evidence';
import { StatusBadge } from '../ui/StatusBadge';
import { X, UserCheck, CheckCircle2, PlusCircle } from 'lucide-react';

interface EvidenceDetailDrawerProps {
  evidence: EvidenceRecord | null;
  isOpen: boolean;
  onClose: () => void;
  onCreateTask?: (evidence: EvidenceRecord) => void;
  onMarkReviewed?: (evidenceId: string) => void;
  isReviewed?: boolean;
}

export const EvidenceDetailDrawer: React.FC<EvidenceDetailDrawerProps> = ({
  evidence,
  isOpen,
  onClose,
  onCreateTask,
  onMarkReviewed,
  isReviewed = false
}) => {
  if (!isOpen || !evidence) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 800,
        backgroundColor: 'rgba(6, 21, 38, 0.4)',
        display: 'flex',
        justifyContent: 'flex-end',
        animation: 'fadeIn 150ms ease-out'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
    >
      <div
        style={{
          width: '100%',
          maxWidth: 'var(--drawer-width)',
          height: '100%',
          backgroundColor: 'var(--color-bg-surface)',
          boxShadow: 'var(--shadow-xl)',
          display: 'flex',
          flexDirection: 'column',
          borderLeft: '1px solid var(--color-border)',
          animation: 'slideInRight 200ms ease-out'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-5)',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-bg-surface-subtle)'
          }}
        >
          <div>
            <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-accent-blue)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Claim Inspector · Why this assessment?
            </div>
            <h2 id="drawer-title" style={{ fontSize: 'var(--font-size-md)', fontWeight: 'var(--font-weight-bold)', marginTop: '2px' }}>
              {evidence.entityName}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="btn btn-sm"
            style={{ padding: '6px', borderRadius: 'var(--radius-full)' }}
            aria-label="Close drawer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: 'var(--space-5)', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          {/* Claim Summary Card */}
          <div
            style={{
              padding: 'var(--space-4)',
              backgroundColor: 'var(--color-bg-surface-muted)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--space-2)' }}>
              <div>
                <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Monitored Property:</span>
                <div style={{ fontWeight: 'var(--font-weight-bold)', fontSize: 'var(--font-size-sm)' }}>{evidence.featureName}</div>
              </div>
              <StatusBadge status={evidence.status} label={evidence.statusLabel} severity={evidence.severityLevel} />
            </div>

            <div style={{ marginTop: 'var(--space-2)' }}>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Asserted Value:</span>
              <div style={{ fontSize: 'var(--font-size-md)', fontWeight: 'var(--font-weight-bold)', color: 'var(--color-navy-900)' }}>
                {evidence.value}
              </div>
            </div>
          </div>

          {/* Reasoning / Why? */}
          <div>
            <h3 style={{ fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-bold)', marginBottom: 'var(--space-2)', color: 'var(--color-navy-900)' }}>
              Why this assessment?
            </h3>
            <div
              style={{
                padding: 'var(--space-3) var(--space-4)',
                backgroundColor: 'var(--color-accent-blue-subtle)',
                borderLeft: '4px solid var(--color-accent-blue)',
                borderRadius: '0 var(--radius-md) var(--radius-md) 0',
                fontSize: 'var(--font-size-sm)',
                color: 'var(--color-text-primary)',
                lineHeight: 'var(--line-height-relaxed)'
              }}
            >
              {evidence.reason}
            </div>
          </div>

          {/* Timestamp Provenance (observed_at, published_at, available_at) */}
          <div>
            <h3 style={{ fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-bold)', marginBottom: 'var(--space-2)', color: 'var(--color-navy-900)' }}>
              Timestamp Provenance
            </h3>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border-subtle)',
                fontSize: 'var(--font-size-xs)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '4px', borderBottom: '1px solid var(--color-border-subtle)' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>1. Observed / Measured at:</span>
                <span className="mono" style={{ fontWeight: 'bold' }}>{new Date(evidence.observedAt).toUTCString().slice(17, 22)} UTC</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '4px', borderBottom: '1px solid var(--color-border-subtle)' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>2. Published by Source at:</span>
                <span className="mono">{new Date(evidence.publishedAt).toUTCString().slice(17, 22)} UTC</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-muted)' }}>3. Available to Platform at:</span>
                <span className="mono" style={{ color: 'var(--color-accent-teal)', fontWeight: 'bold' }}>
                  {new Date(evidence.availableAt).toUTCString().slice(17, 22)} UTC
                </span>
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
              Historical simulation/replay strictly hides this record before <strong>available_at</strong>.
            </div>
          </div>

          {/* Source & Origin */}
          <div>
            <h3 style={{ fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-bold)', marginBottom: 'var(--space-2)', color: 'var(--color-navy-900)' }}>
              Source & Origin Identity
            </h3>
            <div style={{ fontSize: 'var(--font-size-xs)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div>
                <strong>Producer:</strong> {evidence.sourceName}
              </div>
              <div>
                <strong>Origin Group ID:</strong> <span className="mono" style={{ backgroundColor: 'var(--color-bg-surface-muted)', padding: '1px 5px', borderRadius: '3px' }}>{evidence.originId}</span>
              </div>
              {evidence.locationScope && (
                <div>
                  <strong>Geographic Scope:</strong> {evidence.locationScope}
                </div>
              )}
            </div>
          </div>

          {/* Model / Rule Output Metrics */}
          <div>
            <h3 style={{ fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-bold)', marginBottom: 'var(--space-2)', color: 'var(--color-navy-900)' }}>
              Analytical Indices (Demo Fixture)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
              <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Freshness Index</div>
                <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: 'bold' }}>{evidence.freshnessIndex ?? '0.42'}</div>
              </div>
              <div style={{ padding: 'var(--space-3)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>Conflict Score</div>
                <div style={{ fontSize: 'var(--font-size-lg)', fontWeight: 'bold' }}>{evidence.conflictScore ?? '0.67'}</div>
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '6px' }}>
              * Illustrative model values only. Freshness index and conflict score are not calibrated probabilities.
            </div>
          </div>

          {/* Next Action Recommendation */}
          <div
            style={{
              padding: 'var(--space-3)',
              backgroundColor: '#f8fafc',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)'
            }}
          >
            <div style={{ fontWeight: 'bold', fontSize: 'var(--font-size-xs)', marginBottom: '3px' }}>Next Useful Action:</div>
            <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}>
              Dispatch or request a fresh observation of <strong>{evidence.featureName.toLowerCase()}</strong> in {evidence.locationScope || 'the area'}. Preserve the existing claim record for audit continuity.
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-5)',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            gap: 'var(--space-2)',
            backgroundColor: 'var(--color-bg-surface-subtle)'
          }}
        >
          {onCreateTask && (
            <button
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => onCreateTask(evidence)}
            >
              <PlusCircle size={14} />
              <span>Create Task</span>
            </button>
          )}

          {onMarkReviewed && (
            <button
              className="btn"
              onClick={() => onMarkReviewed(evidence.id)}
            >
              {isReviewed ? <CheckCircle2 size={14} style={{ color: 'var(--color-accent-teal)' }} /> : <UserCheck size={14} />}
              <span>{isReviewed ? 'Reviewed' : 'Mark Reviewed'}</span>
            </button>
          )}
        </div>
      </div>
      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); }
          to { transform: translateX(0); }
        }
      `}</style>
    </div>
  );
};
