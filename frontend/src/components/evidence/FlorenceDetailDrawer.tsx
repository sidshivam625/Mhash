import React from 'react';
import { FlorenceRecord } from '../../types/florence';
import { X, ExternalLink, AlertTriangle, GitFork, Hash, HelpCircle } from 'lucide-react';

interface FlorenceDetailDrawerProps {
  record: FlorenceRecord | null;
  onClose: () => void;
  onSelectRecordById?: (recordId: string) => void;
}

export const FlorenceDetailDrawer: React.FC<FlorenceDetailDrawerProps> = ({
  record,
  onClose,
  onSelectRecordById
}) => {

  if (!record) return null;

  const formatIso = (iso: string | null) => {
    if (!iso) return 'Not recorded (null)';
    return `${new Date(iso).toUTCString()} (${iso})`;
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        width: '460px',
        maxWidth: '100vw',
        backgroundColor: 'var(--color-bg-surface)',
        boxShadow: '-4px 0 24px rgba(0,0,0,0.15)',
        zIndex: 1000,
        display: 'flex',
        flexDirection: 'column',
        borderLeft: '1px solid var(--color-border)',
        animation: 'slideInRight 0.2s ease-out'
      }}
      role="dialog"
      aria-labelledby="drawer-title"
    >
      {/* Header */}
      <div
        style={{
          padding: 'var(--space-4)',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start'
        }}
      >
        <div>
          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {record.record_type.replace('_', ' ')} · Record Inspector
          </div>
          <h2 id="drawer-title" style={{ fontSize: 'var(--font-size-lg)', marginTop: '2px', color: 'var(--color-navy-900)' }}>
            {record.id}
          </h2>
        </div>

        <button
          onClick={onClose}
          className="btn btn-sm"
          style={{ padding: '4px', border: 'none', background: 'transparent' }}
          aria-label="Close record detail drawer"
        >
          <X size={18} />
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* Source & Provenance Banner */}
        <div
          style={{
            padding: 'var(--space-3)',
            backgroundColor: '#f8fafc',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', color: 'var(--color-navy-900)' }}>
              {record.source.name}
            </span>
            {record.source.url && (
              <a
                href={record.source.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  fontSize: '11px',
                  color: 'var(--color-accent-blue)',
                  textDecoration: 'none'
                }}
              >
                <span>Upstream Record</span>
                <ExternalLink size={11} />
              </a>
            )}
          </div>

          <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Hash size={13} style={{ flexShrink: 0, color: 'var(--color-text-muted)' }} />
            <span className="mono" style={{ fontSize: '10px', wordBreak: 'break-all' }}>
              SHA-256: {record.provenance.sha256}
            </span>
          </div>

          <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
            Retrieved from public archive at: <span className="mono">{record.retrieved_at}</span>
          </div>
        </div>

        {/* Verification Status Notice */}
        <div
          style={{
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-md)',
            backgroundColor: record.verification_status === 'verified' ? '#e6f7f3' : '#f1f5f9',
            border: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 'var(--space-2)'
          }}
        >
          <HelpCircle size={16} style={{ color: '#64748b', marginTop: '2px', flexShrink: 0 }} />
          <div style={{ fontSize: 'var(--font-size-xs)', lineHeight: 1.4 }}>
            <div>
              Verification Status: <strong style={{ textTransform: 'uppercase' }}>{record.verification_status}</strong>
            </div>
            <div style={{ color: 'var(--color-text-secondary)', marginTop: '2px' }}>
              Archive file integrity is verified via cryptographic hash, but the observational claims remain unverified pending formal post-incident review.
            </div>
          </div>
        </div>

        {/* Timestamps Section */}
        <div>
          <h3 style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginBottom: 'var(--space-2)' }}>
            Independent Timestamps
          </h3>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-2)',
              fontSize: 'var(--font-size-xs)',
              backgroundColor: 'var(--color-bg-surface-subtle)',
              padding: 'var(--space-3)',
              borderRadius: 'var(--radius-md)'
            }}
          >
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Observed At (Physical Event):</span>
              <div className="mono" style={{ fontWeight: 'bold', marginTop: '1px' }}>
                {formatIso(record.observed_at)}
              </div>
            </div>

            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Published At (Upstream Release):</span>
              <div className="mono" style={{ fontWeight: 'bold', marginTop: '1px' }}>
                {formatIso(record.published_at)}
              </div>
            </div>

            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Available At (Historical Ingestion Cutoff):</span>
              <div className="mono" style={{ fontWeight: 'bold', color: 'var(--color-accent-teal)', marginTop: '1px' }}>
                {formatIso(record.available_at)}
              </div>
            </div>
          </div>
        </div>

        {/* Revision & Conflict Relationships */}
        {(record.revision_of || (record.conflicts_with && record.conflicts_with.length > 0) || (record.supports && record.supports.length > 0)) && (
          <div>
            <h3 style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginBottom: 'var(--space-2)' }}>
              Relationships & Version Lineage
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {record.revision_of && (
                <div
                  onClick={() => onSelectRecordById && onSelectRecordById(record.revision_of!)}
                  style={{
                    padding: 'var(--space-2) var(--space-3)',
                    backgroundColor: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: 'var(--font-size-xs)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-2)',
                    cursor: onSelectRecordById ? 'pointer' : 'default'
                  }}
                >
                  <GitFork size={14} style={{ color: '#6d28d9' }} />
                  <div>
                    Revises & supersedes earlier report: <strong>{record.revision_of}</strong>
                  </div>
                </div>
              )}

              {record.conflicts_with && record.conflicts_with.length > 0 && (
                <div
                  style={{
                    padding: 'var(--space-2) var(--space-3)',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: 'var(--font-size-xs)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: '#b91c1c', fontWeight: 'bold' }}>
                    <AlertTriangle size={14} />
                    <span>Conflicting Observation Detected</span>
                  </div>
                  <div style={{ color: '#7f1d1d' }}>
                    Contradicts record:{' '}
                    {record.conflicts_with.map((cId) => (
                      <span
                        key={cId}
                        onClick={() => onSelectRecordById && onSelectRecordById(cId)}
                        style={{
                          textDecoration: onSelectRecordById ? 'underline' : 'none',
                          cursor: onSelectRecordById ? 'pointer' : 'default',
                          fontWeight: 'bold',
                          marginRight: '4px'
                        }}
                      >
                        {cId}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: '10px', color: '#991b1b', fontStyle: 'italic', marginTop: '2px' }}>
                    * Conflicting accounts are retained for analyst inspection rather than silently discarded. Newer reports do not automatically prove older reports were false.
                  </div>
                </div>
              )}

            </div>
          </div>
        )}

        {/* Payload Inspection */}
        <div>
          <h3 style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginBottom: 'var(--space-2)' }}>
            Observed Payload & Parameters
          </h3>

          <div
            style={{
              padding: 'var(--space-3)',
              backgroundColor: '#0f172a',
              color: '#38bdf8',
              borderRadius: 'var(--radius-md)',
              fontSize: '11px',
              overflowX: 'auto',
              fontFamily: 'monospace'
            }}
          >
            <pre style={{ margin: 0 }}>{JSON.stringify(record.payload, null, 2)}</pre>
          </div>
        </div>
      </div>
    </div>
  );
};
