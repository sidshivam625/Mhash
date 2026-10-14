import React, { useState } from 'react';
import { Info, Layers, List } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';

interface MapPoint {
  id: string;
  name: string;
  status: 'contested' | 'ageing' | 'supported';
  x: string;
  y: string;
  property: string;
  value: string;
}

const SAMPLE_POINTS: MapPoint[] = [
  { id: 'p1', name: 'Route R-12 KM 18', status: 'ageing', x: '28%', y: '52%', property: 'Accessibility', value: 'Pre-surge open report' },
  { id: 'p2', name: 'Warning W-04 Sector A', status: 'contested', x: '46%', y: '34%', property: 'Warning Chain', value: 'Version discrepancy' },
  { id: 'p3', name: 'Shelter S-02 Civic', status: 'supported', x: '18%', y: '32%', property: 'Capacity', value: '18 beds remaining' },
  { id: 'p4', name: 'Causeway Bridge B-04', status: 'contested', x: '60%', y: '64%', property: 'Clearance', value: 'Overtopped deck' }
];

export const IllustrativeMapPanel: React.FC<{ onSelectPoint?: (id: string) => void }> = ({ onSelectPoint }) => {
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(SAMPLE_POINTS[0]);
  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* View Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
          <Info size={14} />
          <span>Illustrative Mock Map · Vector geometry for prototype orientation</span>
        </div>
        <div style={{ display: 'flex', gap: '4px', backgroundColor: 'var(--color-bg-surface-muted)', padding: '2px', borderRadius: 'var(--radius-md)' }}>
          <button
            onClick={() => setViewMode('map')}
            className={`btn btn-sm ${viewMode === 'map' ? 'btn-primary' : ''}`}
            aria-pressed={viewMode === 'map'}
          >
            <Layers size={12} />
            <span>Map View</span>
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : ''}`}
            aria-pressed={viewMode === 'list'}
          >
            <List size={12} />
            <span>Accessible List</span>
          </button>
        </div>
      </div>

      {viewMode === 'map' ? (
        <div
          style={{
            height: '320px',
            position: 'relative',
            overflow: 'hidden',
            backgroundColor: '#e7eff5',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            backgroundImage: `
              linear-gradient(35deg, transparent 48%, #d7e4ec 49%, #d7e4ec 50%, transparent 51%),
              linear-gradient(120deg, transparent 48%, #d7e4ec 49%, #d7e4ec 50%, transparent 51%)
            `,
            backgroundSize: '140px 100px, 180px 160px'
          }}
          role="img"
          aria-label="Illustrative vector map showing disaster points of interest and asset conditions"
        >
          {/* Water Area */}
          <div
            style={{
              position: 'absolute',
              right: '-40px',
              top: '-30px',
              width: '46%',
              height: '130%',
              backgroundColor: '#cfe6f4',
              transform: 'rotate(8deg)',
              borderLeft: '3px solid #9fcbe3',
              borderRadius: '45% 0 0 50%'
            }}
          />

          {/* Land Poly Shape */}
          <div
            style={{
              position: 'absolute',
              left: '6%',
              top: '12%',
              width: '62%',
              height: '76%',
              backgroundColor: '#d8e8cf',
              clipPath: 'polygon(8% 6%, 55% 0%, 82% 16%, 100% 48%, 85% 76%, 62% 95%, 20% 80%, 0 50%)',
              opacity: 0.92,
              border: '1px solid #bfd6b2'
            }}
          />

          {/* Roads */}
          <div style={{ position: 'absolute', left: '8%', top: '50%', width: '70%', height: '4px', backgroundColor: '#ffffff', border: '1px solid #c2cfd3', borderRadius: '4px', transform: 'rotate(-16deg)' }} />
          <div style={{ position: 'absolute', left: '18%', top: '24%', width: '58%', height: '4px', backgroundColor: '#ffffff', border: '1px solid #c2cfd3', borderRadius: '4px', transform: 'rotate(32deg)' }} />
          <div style={{ position: 'absolute', left: '44%', top: '22%', width: '46%', height: '4px', backgroundColor: '#ffffff', border: '1px solid #c2cfd3', borderRadius: '4px', transform: 'rotate(78deg)' }} />

          {/* Labels */}
          <span style={{ position: 'absolute', left: '8%', top: '12%', backgroundColor: 'rgba(255,255,255,0.88)', padding: '3px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: '#334e68' }}>
            NORTH DISTRICT
          </span>
          <span style={{ position: 'absolute', left: '32%', top: '80%', backgroundColor: 'rgba(255,255,255,0.88)', padding: '3px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: '#334e68' }}>
            COASTAL SECTOR A
          </span>
          <span style={{ position: 'absolute', right: '8%', top: '16%', backgroundColor: 'rgba(255,255,255,0.88)', padding: '3px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: '#105273' }}>
            MARITIME INSHORE
          </span>

          {/* Interactive Pins */}
          {SAMPLE_POINTS.map((pt) => {
            const isSelected = selectedPoint?.id === pt.id;
            const pinColor = pt.status === 'contested' ? '#ba3f48' : pt.status === 'ageing' ? '#a9670a' : '#14766f';

            return (
              <button
                key={pt.id}
                onClick={() => {
                  setSelectedPoint(pt);
                  onSelectPoint?.(pt.id);
                }}
                style={{
                  position: 'absolute',
                  left: pt.x,
                  top: pt.y,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 10,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0
                }}
                aria-label={`Inspect ${pt.name}: ${pt.property} is ${pt.value}`}
              >
                <div
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50% 50% 50% 4px',
                    transform: 'rotate(-45deg)',
                    backgroundColor: pinColor,
                    border: isSelected ? '3px solid #ffffff' : '2px solid #ffffff',
                    boxShadow: isSelected ? '0 0 0 3px #1d6fa5, 0 4px 12px rgba(0,0,0,0.3)' : '0 2px 8px rgba(0,0,0,0.25)',
                    display: 'grid',
                    placeItems: 'center',
                    transition: 'transform var(--transition-fast)'
                  }}
                >
                  <span style={{ transform: 'rotate(45deg)', color: '#ffffff', fontWeight: 'bold', fontSize: '12px' }}>
                    {pt.status === 'contested' ? '!' : pt.status === 'ageing' ? '?' : '✓'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        /* Accessible List Alternative */
        <div className="card" style={{ padding: 'var(--space-3)' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Location / Asset</th>
                <th>Monitored Property</th>
                <th>Current Status</th>
                <th>Status Meaning</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_POINTS.map((pt) => (
                <tr key={pt.id} onClick={() => onSelectPoint?.(pt.id)} style={{ cursor: 'pointer' }}>
                  <td style={{ fontWeight: 'bold' }}>{pt.name}</td>
                  <td>{pt.property}</td>
                  <td>{pt.value}</td>
                  <td>
                    <StatusBadge status={pt.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Selected Point Summary & Legend */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-4)', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ba3f48' }} />
            Contested / Discrepancy
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#a9670a' }} />
            Ageing Evidence
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#14766f' }} />
            Recently Supported
          </span>
        </div>

        {selectedPoint && (
          <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-navy-900)', fontWeight: 'var(--font-weight-medium)' }}>
            Selected: <strong>{selectedPoint.name}</strong> ({selectedPoint.property}: {selectedPoint.value})
          </div>
        )}
      </div>
    </div>
  );
};
