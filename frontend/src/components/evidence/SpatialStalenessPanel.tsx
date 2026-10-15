import React, { useState } from 'react';
import { SpatialStalenessCell, FlorenceRecord } from '../../types/florence';
import { FlorenceMapLibreCanvas } from './map/FlorenceMapLibreCanvas';
import { Info, Map as MapIcon, Grid, Table } from 'lucide-react';

interface SpatialStalenessPanelProps {
  cells: SpatialStalenessCell[];
  records: FlorenceRecord[];
  cutoffTimeIso: string;
  selectedZoneId: string | null;
  selectedRecordId?: string | null;
  onSelectZone: (zoneId: string) => void;
  onSelectRecord?: (record: FlorenceRecord) => void;
}

export const SpatialStalenessPanel: React.FC<SpatialStalenessPanelProps> = ({
  cells,
  records,
  cutoffTimeIso,
  selectedZoneId,
  selectedRecordId,
  onSelectZone,
  onSelectRecord
}) => {
  const [viewMode, setViewMode] = useState<'map' | 'visual_grid' | 'table_accessible'>('map');

  const getCategoryBadge = (cat: SpatialStalenessCell['staleness_category']) => {
    switch (cat) {
      case 'fresh':
        return { label: 'Fresh (<3h)', bg: '#e6f7f3', text: '#0e625c', border: '#bbf7d0', indicator: '#10b981' };
      case 'aging':
        return { label: 'Aging (3–6h)', bg: '#fff4dc', text: '#8c5306', border: '#fed7aa', indicator: '#f59e0b' };
      case 'stale':
        return { label: 'Stale (>6h)', bg: '#fee2e2', text: '#991b1b', border: '#fca5a5', indicator: '#ef4444' };
      case 'no_data':
      default:
        return { label: 'No Recent Data', bg: '#f1f5f9', text: '#475569', border: '#cbd5e1', indicator: '#94a3b8' };
    }
  };

  const formatShortTime = (iso: string | null) => {
    if (!iso) return 'None recorded';
    const date = new Date(iso);
    return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${date.toTimeString().slice(0, 5)} UTC`;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <h2 className="card-title">Geographic Information Staleness Heatmap</h2>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 'bold',
                padding: '2px 6px',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--color-accent-teal-subtle)',
                color: 'var(--color-accent-teal)',
                border: '1px solid var(--color-border)'
              }}
            >
              MAPLIBRE GIS LAYER
            </span>
          </div>
          <p className="card-subtitle">
            True geographic MapLibre polygon layer showing regional data freshness and reporting latency.
          </p>
        </div>

        {/* View Toggle */}
        <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
          <button
            className={`btn btn-sm ${viewMode === 'map' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('map')}
            style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            aria-label="Switch to MapLibre GIS view"
          >
            <MapIcon size={12} />
            <span>Map View</span>
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'visual_grid' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('visual_grid')}
            style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            aria-label="Switch to visual sector grid"
          >
            <Grid size={12} />
            <span>Sector Grid</span>
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'table_accessible' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('table_accessible')}
            style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
            aria-label="Switch to accessible data table"
          >
            <Table size={12} />
            <span>Accessible Table</span>
          </button>
        </div>
      </div>


      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* Documented Spatial Aggregation Definition */}
        <div
          style={{
            padding: 'var(--space-3)',
            backgroundColor: '#f8fafc',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            fontSize: 'var(--font-size-xs)',
            color: 'var(--color-text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Info size={15} style={{ color: 'var(--color-accent-blue)' }} />
            <strong style={{ color: 'var(--color-navy-900)' }}>Documented Aggregation Model Specifications:</strong>
          </div>
          <ul style={{ margin: '0 0 0 var(--space-4)', padding: 0, lineHeight: 1.5 }}>
            <li><strong>Spatial Cell Definition:</strong> Coastal NC Emergency Reporting Sectors based on river basin & county transit corridors.</li>
            <li><strong>Time Window:</strong> Sliding 12-hour operational window evaluated backwards from replay cutoff ({formatShortTime(cutoffTimeIso)}).</li>
            <li><strong>Missing Timestamp Rule:</strong> Records with null <code>observed_at</code> are excluded from age calculation so they never produce false recency.</li>
            <li><strong>Thresholds:</strong> Fresh = &lt;3h elapsed | Aging = 3–6h elapsed | Stale = &gt;6h elapsed | No Data = Zero records in window.</li>
          </ul>
        </div>

        {/* Legend */}
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
            padding: 'var(--space-2) var(--space-3)',
            backgroundColor: 'var(--color-bg-surface-subtle)',
            borderRadius: 'var(--radius-xs)',
            fontSize: '11px'
          }}
        >
          <span style={{ fontWeight: 'bold', color: 'var(--color-text-secondary)' }}>Staleness Legend:</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#10b981' }}></span>
            Fresh (&lt;3h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#f59e0b' }}></span>
            Aging (3–6h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#ef4444' }}></span>
            Stale (&gt;6h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: '#94a3b8' }}></span>
            No Data Recorded
          </span>
        </div>

        {/* View Content */}
        {viewMode === 'map' ? (
          <FlorenceMapLibreCanvas
            key="florence-maplibre-canvas"
            cells={cells}
            records={records}
            selectedZoneId={selectedZoneId}
            selectedRecordId={selectedRecordId}
            onSelectZone={onSelectZone}
            onSelectRecord={onSelectRecord}
            height="440px"
          />
        ) : viewMode === 'visual_grid' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--space-3)' }}>

            {cells.map((cell) => {
              const isSelected = selectedZoneId === cell.zone_id;
              const catBadge = getCategoryBadge(cell.staleness_category);

              return (
                <div
                  key={cell.zone_id}
                  onClick={() => onSelectZone(cell.zone_id)}
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    border: isSelected ? '2px solid var(--color-accent-blue)' : `1px solid ${catBadge.border}`,
                    backgroundColor: isSelected ? 'var(--color-accent-blue-subtle)' : 'var(--color-bg-surface)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--space-2)',
                    boxShadow: isSelected ? '0 2px 8px rgba(0,0,0,0.06)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <strong style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-navy-900)' }}>
                        {cell.zone_name}
                      </strong>
                      <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>{cell.county}</div>
                    </div>

                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: '700',
                        padding: '2px 6px',
                        borderRadius: 'var(--radius-xs)',
                        backgroundColor: catBadge.bg,
                        color: catBadge.text,
                        border: `1px solid ${catBadge.border}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: catBadge.indicator }}></span>
                      {catBadge.label}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)', fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: 'var(--space-1)' }}>
                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Records in Window: </span>
                      <strong>{cell.record_count}</strong>
                    </div>

                    <div>
                      <span style={{ color: 'var(--color-text-muted)' }}>Dominant Source: </span>
                      <span>{cell.dominant_source_name || 'None'}</span>
                    </div>

                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--color-text-muted)' }}>Newest Observation: </span>
                      <strong>{formatShortTime(cell.newest_observed_at)}</strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="table-container">
            <table className="data-table" aria-label="Spatial staleness data table">
              <thead>
                <tr>
                  <th>Sector / County</th>
                  <th>Staleness Status</th>
                  <th>Newest Observation Time</th>
                  <th>Active Records</th>
                  <th>Dominant Reporting Agency</th>
                </tr>
              </thead>
              <tbody>
                {cells.map((cell) => {
                  const catBadge = getCategoryBadge(cell.staleness_category);
                  const isSelected = selectedZoneId === cell.zone_id;

                  return (
                    <tr
                      key={cell.zone_id}
                      onClick={() => onSelectZone(cell.zone_id)}
                      style={{
                        cursor: 'pointer',
                        backgroundColor: isSelected ? 'var(--color-accent-blue-subtle)' : undefined
                      }}
                    >
                      <td>
                        <strong>{cell.zone_name}</strong>
                        <div style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>{cell.county}</div>
                      </td>
                      <td>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 'bold',
                            padding: '2px 6px',
                            borderRadius: 'var(--radius-xs)',
                            backgroundColor: catBadge.bg,
                            color: catBadge.text,
                            border: `1px solid ${catBadge.border}`
                          }}
                        >
                          {catBadge.label}
                        </span>
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: '11px' }}>
                          {formatShortTime(cell.newest_observed_at)}
                        </span>
                      </td>
                      <td>{cell.record_count}</td>
                      <td>{cell.dominant_source_name || 'None'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
