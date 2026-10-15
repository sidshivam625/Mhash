import React from 'react';
import { FlorenceRecord } from '../../types/florence';
import { AlertTriangle, GitFork, AlertCircle } from 'lucide-react';


interface MultiSourceTimelineProps {
  records: FlorenceRecord[];
  unknownAvailabilityRecords: FlorenceRecord[];
  cutoffTimeIso: string;
  selectedRecordId: string | null;
  onSelectRecord: (record: FlorenceRecord) => void;
}

export const MultiSourceTimeline: React.FC<MultiSourceTimelineProps> = ({
  records,
  unknownAvailabilityRecords,
  cutoffTimeIso,
  selectedRecordId,
  onSelectRecord
}) => {
  // Sort available records chronologically by available_at (or observed_at fallback)
  const sortedRecords = [...records].sort((a, b) => {
    const timeA = new Date(a.available_at || a.observed_at || a.published_at || 0).getTime();
    const timeB = new Date(b.available_at || b.observed_at || b.published_at || 0).getTime();
    return timeA - timeB;
  });

  const getAuthorityBadge = (authority?: string) => {
    switch (authority) {
      case 'official_meteorological':
        return { label: 'NOAA NHC (Tier 1)', bg: '#e0f2fe', text: '#0369a1', border: '#bae6fd' };
      case 'calibrated_sensor':
        return { label: 'USGS Sensor (Tier 2)', bg: '#e6f7f3', text: '#0e625c', border: '#bbf7d0' };
      case 'transport_authority':
        return { label: 'NCDOT (Tier 2)', bg: '#fef3c7', text: '#92400e', border: '#fde68a' };
      case 'emergency_management':
        return { label: 'NCEM (Tier 1)', bg: '#f3e8ff', text: '#6b21a8', border: '#e9d5ff' };
      case 'crowdsourced':
      default:
        return { label: 'Crowdsourced (Unverified)', bg: '#f1f5f9', text: '#475569', border: '#cbd5e1' };
    }
  };

  const formatShortTime = (iso: string | null) => {
    if (!iso) return 'Not recorded';
    const date = new Date(iso);
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${date.toTimeString().slice(0, 5)} UTC`;
  };

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div className="card-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <h2 className="card-title">Multi-Source Chronological Timeline</h2>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 'bold',
                padding: '2px 6px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--color-accent-blue-subtle)',
                color: 'var(--color-accent-blue)',
                border: '1px solid var(--color-border)'
              }}
            >
              STRICT CAUSAL REPLAY
            </span>
          </div>
          <p className="card-subtitle">
            Records ordered by platform ingestion time (<code>available_at</code>). Preserves independent observation vs ingestion lag.
          </p>
        </div>

        <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', textAlign: 'right' }}>
          <div>Cutoff Gate:</div>
          <strong className="mono" style={{ color: 'var(--color-accent-teal)' }}>
            {formatShortTime(cutoffTimeIso)}
          </strong>
        </div>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* Timeline Items Track */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {sortedRecords.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 'var(--space-8)', color: 'var(--color-text-muted)' }}>
              No records were available to the system prior to {formatShortTime(cutoffTimeIso)}.
            </div>
          ) : (
            sortedRecords.map((rec) => {
              const isSelected = selectedRecordId === rec.id;
              const authStyle = getAuthorityBadge(rec.source.authority_tier);
              const hasConflict = rec.conflicts_with && rec.conflicts_with.length > 0;
              const isRevision = !!rec.revision_of;
              const missingObserved = rec.observed_at === null;

              return (
                <div
                  key={rec.id}
                  onClick={() => onSelectRecord(rec)}
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    border: isSelected ? '2px solid var(--color-accent-blue)' : '1px solid var(--color-border)',
                    backgroundColor: isSelected ? 'var(--color-accent-blue-subtle)' : 'var(--color-bg-surface)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    boxShadow: isSelected ? '0 2px 8px rgba(0,0,0,0.06)' : 'none'
                  }}
                >
                  {/* Top line: Source, Authority & Type */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: '700',
                          padding: '1px 6px',
                          borderRadius: 'var(--radius-xs)',
                          backgroundColor: authStyle.bg,
                          color: authStyle.text,
                          border: `1px solid ${authStyle.border}`
                        }}
                      >
                        {authStyle.label}
                      </span>
                      <strong style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                        {rec.source.name}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      {hasConflict && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: 'var(--radius-xs)',
                            backgroundColor: '#fef2f2',
                            color: '#b91c1c',
                            border: '1px solid #fecaca',
                            fontWeight: '600'
                          }}
                        >
                          <AlertTriangle size={11} />
                          <span>Conflicting Report</span>
                        </span>
                      )}

                      {isRevision && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: 'var(--radius-xs)',
                            backgroundColor: '#f5f3ff',
                            color: '#6d28d9',
                            border: '1px solid #ddd6fe',
                            fontWeight: '600'
                          }}
                        >
                          <GitFork size={11} />
                          <span>Revises Earlier Record</span>
                        </span>
                      )}

                      <span className="mono" style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                        {rec.id}
                      </span>
                    </div>
                  </div>

                  {/* Summary Payload / Claim */}
                  <div style={{ margin: 'var(--space-2) 0', fontSize: 'var(--font-size-sm)' }}>
                    {rec.record_type === 'storm_advisory' && (
                      <div>
                        <strong>{rec.payload.storm_name}</strong> · Advisory #{rec.payload.advisory_number} ·{' '}
                        <span>Winds {rec.payload.max_sustained_wind_mph} mph</span> ·{' '}
                        <span>Pressure {rec.payload.minimum_central_pressure_mb} mb</span>
                        {rec.payload.storm_surge_warning && (
                          <div style={{ color: '#b91c1c', fontSize: 'var(--font-size-xs)', marginTop: '2px' }}>
                            Surge Warning: {rec.payload.storm_surge_warning}
                          </div>
                        )}
                      </div>
                    )}

                    {rec.record_type === 'river_gauge' && (
                      <div>
                        <strong>{rec.payload.station_name}</strong> · Stage:{' '}
                        <strong>{rec.payload.gauge_height_feet} ft</strong> (Flood Stage: {rec.payload.flood_stage_feet} ft) ·{' '}
                        <span style={{ color: '#b45309' }}>{rec.payload.flood_category}</span>
                      </div>
                    )}

                    {rec.record_type === 'road_closure' && (
                      <div>
                        <strong>{rec.payload.route}</strong> (MM {rec.payload.mile_marker}, {rec.payload.county}) ·{' '}
                        <span style={{ color: '#b91c1c', fontWeight: 'bold' }}>{rec.payload.closure_status}</span> ·{' '}
                        <span style={{ color: 'var(--color-text-secondary)' }}>{rec.payload.condition_reason}</span>
                      </div>
                    )}

                    {rec.record_type === 'field_report' && (
                      <div style={{ fontStyle: 'italic', color: 'var(--color-text-secondary)' }}>
                        "{rec.payload.claim_text}"
                      </div>
                    )}

                    {rec.record_type === 'shelter_status' && (
                      <div>
                        <strong>{rec.payload.facility_name}</strong> · {rec.payload.status} ·{' '}
                        <span>Open: {rec.payload.open_capacity} / {rec.payload.total_beds} beds</span>
                      </div>
                    )}
                  </div>

                  {/* Independent Timestamps Grid */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                      gap: 'var(--space-2)',
                      padding: 'var(--space-2)',
                      backgroundColor: 'var(--color-bg-surface-subtle)',
                      borderRadius: 'var(--radius-xs)',
                      fontSize: '11px',
                      color: 'var(--color-text-secondary)'
                    }}
                  >
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Observed: </span>
                      {missingObserved ? (
                        <span style={{ color: '#b45309', fontWeight: 'bold' }}>Unrecorded (null)</span>
                      ) : (
                        <strong className="mono">{formatShortTime(rec.observed_at)}</strong>
                      )}
                    </div>

                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Published: </span>
                      <strong className="mono">{formatShortTime(rec.published_at)}</strong>
                    </div>

                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Ingested (Available): </span>
                      <strong className="mono" style={{ color: 'var(--color-accent-teal)' }}>
                        {formatShortTime(rec.available_at)}
                      </strong>
                    </div>

                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Verification: </span>
                      <span
                        style={{
                          textTransform: 'uppercase',
                          fontWeight: 'bold',
                          color: rec.verification_status === 'verified' ? '#0e625c' : '#64748b'
                        }}
                      >
                        {rec.verification_status}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Separate Section for Unknown Availability Records */}
        {unknownAvailabilityRecords.length > 0 && (
          <div
            style={{
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              border: '1px dashed #cbd5e1',
              backgroundColor: '#f8fafc'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
              <AlertCircle size={15} style={{ color: '#64748b' }} />
              <strong style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-navy-900)' }}>
                Records with Unrecorded Platform Availability ({unknownAvailabilityRecords.length})
              </strong>
            </div>
            <p style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginBottom: 'var(--space-2)' }}>
              These records have <code>available_at: null</code> in the archive. To uphold causal evaluation integrity, they are not placed on the historical replay scrubber axis because doing so would fabricate historical ingestion times.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {unknownAvailabilityRecords.map((rec) => (
                <div
                  key={rec.id}
                  onClick={() => onSelectRecord(rec)}
                  style={{
                    padding: '6px var(--space-3)',
                    backgroundColor: 'white',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    cursor: 'pointer',
                    fontSize: 'var(--font-size-xs)'
                  }}
                >
                  <div>
                    <strong>{rec.source.name}</strong> · {rec.id}
                    <span style={{ color: 'var(--color-text-muted)', marginLeft: 'var(--space-2)' }}>
                      (Observed: {formatShortTime(rec.observed_at)})
                    </span>
                  </div>
                  <span style={{ fontSize: '10px', color: '#b45309', fontWeight: 'bold' }}>available_at = null</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
