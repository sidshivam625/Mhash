import React, { useState } from 'react';
import { Info, Layers, List, ZoomIn, ZoomOut, Compass, Eye } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';

export interface MapFeature {
  id: string;
  name: string;
  property: string;
  value: string;
  status: 'supported' | 'ageing' | 'contested' | 'delayed';
  severityLevel: 'green' | 'amber' | 'red' | 'blue';
  x: string;
  y: string;
  type: 'shelter' | 'hazard' | 'road' | 'telemetry' | 'unit';
  details: string;
}

const MOCK_MAP_FEATURES: MapFeature[] = [
  {
    id: 'ev-road-01',
    name: 'Route R-12 (KM 14-22)',
    property: 'Accessibility',
    value: 'Pre-surge open report',
    status: 'ageing',
    severityLevel: 'amber',
    x: '30%',
    y: '54%',
    type: 'road',
    details: 'Reported passable prior to 10:20 water surge. Requires fresh field reconfirmation.'
  },
  {
    id: 'ev-warning-03',
    name: 'Sector A Coastal Warning W-04',
    property: 'Bulletin Chain',
    value: 'Version conflict (v1 vs v2)',
    status: 'contested',
    severityLevel: 'red',
    x: '46%',
    y: '32%',
    type: 'hazard',
    details: 'Multiple active bulletin revisions without explicit revocation chain.'
  },
  {
    id: 'ev-shelter-02',
    name: 'Shelter S-02 Civic Center',
    property: 'Capacity',
    value: '18 beds remaining',
    status: 'supported',
    severityLevel: 'green',
    x: '18%',
    y: '34%',
    type: 'shelter',
    details: 'Direct coordinator headcount confirms 18 beds available. Road passability to site is separate.'
  },
  {
    id: 'ev-bridge-04',
    name: 'Causeway Bridge B-04',
    property: 'Water Clearance',
    value: 'Deck submerged +0.35m',
    status: 'contested',
    severityLevel: 'red',
    x: '62%',
    y: '65%',
    type: 'hazard',
    details: 'Telemetry ST-99 reports deck overtopped; physical barrier verification active.'
  },
  {
    id: 'ev-power-05',
    name: 'Sector A Substation',
    property: 'Grid Feeder',
    value: 'Telemetry link delayed',
    status: 'delayed',
    severityLevel: 'amber',
    x: '75%',
    y: '25%',
    type: 'telemetry',
    details: 'SCADA heartbeat missed for 22 min. Last known state: Feeder 2 tripped.'
  },
  {
    id: 'unit-4-pos',
    name: 'Responder Unit 4',
    property: 'Field Mission',
    value: 'En route to Causeway Bridge',
    status: 'supported',
    severityLevel: 'blue',
    x: '52%',
    y: '58%',
    type: 'unit',
    details: 'Assigned to verify physical barrier status on west bridgehead.'
  }
];

interface IllustrativeMapPanelProps {
  onSelectFeature?: (featureId: string) => void;
  selectedFeatureId?: string | null;
  height?: string;
  showLayers?: boolean;
}

export const IllustrativeMapPanel: React.FC<IllustrativeMapPanelProps> = ({
  onSelectFeature,
  selectedFeatureId,
  height = '360px',
  showLayers = true
}) => {
  const [mapMode, setMapMode] = useState<'terrain' | 'satellite' | 'inundation'>('terrain');
  const [activeLayer, setActiveLayer] = useState<'all' | 'shelters' | 'hazards' | 'roads'>('all');
  const [viewFormat, setViewFormat] = useState<'map' | 'list'>('map');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [hoveredFeature, setHoveredFeature] = useState<MapFeature | null>(null);

  const selectedFeature = MOCK_MAP_FEATURES.find((f) => f.id === selectedFeatureId) || MOCK_MAP_FEATURES[0];

  const filteredFeatures = MOCK_MAP_FEATURES.filter((f) => {
    if (activeLayer === 'shelters') return f.type === 'shelter';
    if (activeLayer === 'hazards') return f.type === 'hazard';
    if (activeLayer === 'roads') return f.type === 'road';
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* Top Map Header & Layer Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        {showLayers && (
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '4px', backgroundColor: 'var(--color-bg-surface-subtle)', padding: '3px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
              <button
                onClick={() => setMapMode('terrain')}
                className={`btn btn-sm ${mapMode === 'terrain' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Terrain Base
              </button>
              <button
                onClick={() => setMapMode('satellite')}
                className={`btn btn-sm ${mapMode === 'satellite' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Satellite Layer
              </button>
              <button
                onClick={() => setMapMode('inundation')}
                className={`btn btn-sm ${mapMode === 'inundation' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Surge & Inundation
              </button>
            </div>

            {/* Feature Category Filter */}
            <div style={{ display: 'flex', gap: '4px', backgroundColor: 'var(--color-bg-surface-subtle)', padding: '3px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
              <button
                onClick={() => setActiveLayer('all')}
                className={`btn btn-sm ${activeLayer === 'all' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                All Features
              </button>
              <button
                onClick={() => setActiveLayer('shelters')}
                className={`btn btn-sm ${activeLayer === 'shelters' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Shelters
              </button>
              <button
                onClick={() => setActiveLayer('hazards')}
                className={`btn btn-sm ${activeLayer === 'hazards' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Hazards
              </button>
              <button
                onClick={() => setActiveLayer('roads')}
                className={`btn btn-sm ${activeLayer === 'roads' ? 'btn-primary' : ''}`}
                style={{ fontSize: '11px', padding: '3px 8px' }}
              >
                Roads
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div style={{ display: 'flex', gap: '4px', backgroundColor: 'var(--color-bg-surface-subtle)', padding: '3px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }}>
            <button
              onClick={() => setViewFormat('map')}
              className={`btn btn-sm ${viewFormat === 'map' ? 'btn-primary' : ''}`}
              aria-label="Map spatial view"
            >
              <Layers size={13} />
              <span>Map View</span>
            </button>
            <button
              onClick={() => setViewFormat('list')}
              className={`btn btn-sm ${viewFormat === 'list' ? 'btn-primary' : ''}`}
              aria-label="Accessible list view"
            >
              <List size={13} />
              <span>Accessible Table</span>
            </button>
          </div>
        </div>
      </div>

      {viewFormat === 'map' ? (
        <div
          style={{
            height,
            position: 'relative',
            overflow: 'hidden',
            backgroundColor: 'var(--map-bg)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            backgroundImage: `
              linear-gradient(35deg, transparent 48%, var(--map-grid-color) 49%, var(--map-grid-color) 50%, transparent 51%),
              linear-gradient(120deg, transparent 48%, var(--map-grid-color) 49%, var(--map-grid-color) 50%, transparent 51%)
            `,
            backgroundSize: '120px 80px, 160px 140px',
            transform: `scale(${zoomLevel})`,
            transformOrigin: 'center center',
            transition: 'transform var(--transition-normal)'
          }}
          role="img"
          aria-label="Geospatial tactical command map showing disaster infrastructure and evidence points"
        >
          {/* Maritime Water Body */}
          <div
            style={{
              position: 'absolute',
              right: '-50px',
              top: '-40px',
              width: '48%',
              height: '140%',
              backgroundColor: 'var(--map-water-color)',
              transform: 'rotate(7deg)',
              borderLeft: mapMode === 'inundation' ? '3px solid #f87171' : '3px solid #38bdf8',
              borderRadius: '45% 0 0 50%',
              opacity: 0.95
            }}
          />

          {/* Inundation Surge Overlay Polygon */}
          {mapMode === 'inundation' && (
            <div
              style={{
                position: 'absolute',
                left: '24%',
                top: '40%',
                width: '45%',
                height: '45%',
                backgroundColor: 'rgba(239, 68, 68, 0.22)',
                border: '2px dashed #f87171',
                borderRadius: '60% 40% 70% 30% / 50% 60% 40% 50%',
                pointerEvents: 'none',
                animation: 'radarPulse 3s infinite'
              }}
            >
              <span style={{ position: 'absolute', right: '15px', top: '15px', fontSize: '9px', fontWeight: 'bold', color: '#f87171', textTransform: 'uppercase' }}>
                Active Surge Inundation Zone
              </span>
            </div>
          )}

          {/* Land Mass Polygon */}
          <div
            style={{
              position: 'absolute',
              left: '5%',
              top: '10%',
              width: '64%',
              height: '78%',
              backgroundColor: 'var(--map-land-color)',
              clipPath: 'polygon(6% 8%, 56% 0%, 84% 18%, 100% 48%, 86% 76%, 60% 96%, 18% 82%, 0 52%)',
              opacity: mapMode === 'satellite' ? 0.7 : 0.88,
              border: '1px solid var(--color-border)'
            }}
          />

          {/* Roads & Causeway Grid */}
          <div
            style={{
              position: 'absolute',
              left: '8%',
              top: '52%',
              width: '72%',
              height: '5px',
              backgroundColor: 'var(--map-road-color)',
              borderRadius: '4px',
              transform: 'rotate(-16deg)',
              boxShadow: '0 0 6px var(--map-road-glow)'
            }}
            title="Route R-12 Arterial Highway"
          />
          <div
            style={{
              position: 'absolute',
              left: '18%',
              top: '22%',
              width: '56%',
              height: '4px',
              backgroundColor: 'var(--map-road-color)',
              borderRadius: '4px',
              transform: 'rotate(32deg)'
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '42%',
              top: '20%',
              width: '48%',
              height: '4px',
              backgroundColor: 'var(--map-road-color)',
              borderRadius: '4px',
              transform: 'rotate(78deg)'
            }}
          />

          {/* Region Text Labels */}
          <span style={{ position: 'absolute', left: '8%', top: '14%', backgroundColor: 'var(--color-bg-surface)', padding: '2px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)', boxShadow: 'var(--shadow-xs)' }}>
            NORTH DISTRICT
          </span>
          <span style={{ position: 'absolute', left: '30%', top: '82%', backgroundColor: 'var(--color-bg-surface)', padding: '2px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)', boxShadow: 'var(--shadow-xs)' }}>
            COASTAL SECTOR A
          </span>
          <span style={{ position: 'absolute', right: '10%', top: '18%', backgroundColor: 'var(--color-bg-surface)', padding: '2px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', color: 'var(--color-accent-blue)', border: '1px solid var(--color-border)', boxShadow: 'var(--shadow-xs)' }}>
            MARITIME INSHORE
          </span>

          {/* Floating Zoom & Compass Controls */}
          <div style={{ position: 'absolute', right: '14px', top: '14px', display: 'flex', flexDirection: 'column', gap: '4px', zIndex: 15 }}>
            <button
              onClick={() => setZoomLevel((z) => Math.min(1.4, z + 0.1))}
              className="btn btn-sm"
              style={{ padding: '6px', backgroundColor: 'var(--color-bg-surface)', color: 'var(--color-text-primary)' }}
              title="Zoom In"
              aria-label="Zoom In"
            >
              <ZoomIn size={14} />
            </button>
            <button
              onClick={() => setZoomLevel((z) => Math.max(0.9, z - 0.1))}
              className="btn btn-sm"
              style={{ padding: '6px', backgroundColor: 'var(--color-bg-surface)', color: 'var(--color-text-primary)' }}
              title="Zoom Out"
              aria-label="Zoom Out"
            >
              <ZoomOut size={14} />
            </button>
            <button
              onClick={() => setZoomLevel(1)}
              className="btn btn-sm"
              style={{ padding: '6px', backgroundColor: 'var(--color-bg-surface)', color: 'var(--color-text-primary)' }}
              title="Reset View"
              aria-label="Reset Map View"
            >
              <Compass size={14} />
            </button>
          </div>

          {/* Interactive Feature Pins */}
          {filteredFeatures.map((pt) => {
            const isSelected = (selectedFeatureId || selectedFeature?.id) === pt.id;
            const isHovered = hoveredFeature?.id === pt.id;

            let pinBg = '#0d9488'; // default teal
            let pinSymbol = '✓';

            if (pt.type === 'hazard') {
              pinBg = '#ef4444';
              pinSymbol = '!';
            } else if (pt.type === 'road') {
              pinBg = '#f59e0b';
              pinSymbol = '◷';
            } else if (pt.type === 'shelter') {
              pinBg = '#10b981';
              pinSymbol = '⌂';
            } else if (pt.type === 'unit') {
              pinBg = '#0284c7';
              pinSymbol = '↗';
            } else if (pt.type === 'telemetry') {
              pinBg = '#8b5cf6';
              pinSymbol = '⌁';
            }

            return (
              <div
                key={pt.id}
                style={{
                  position: 'absolute',
                  left: pt.x,
                  top: pt.y,
                  transform: 'translate(-50%, -50%)',
                  zIndex: isSelected ? 30 : 20
                }}
              >
                <button
                  onClick={() => onSelectFeature?.(pt.id)}
                  onMouseEnter={() => setHoveredFeature(pt)}
                  onMouseLeave={() => setHoveredFeature(null)}
                  style={{
                    border: 'none',
                    background: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    position: 'relative'
                  }}
                  aria-label={`${pt.name}: ${pt.property} is ${pt.value}`}
                >
                  {/* Radar pulse ring for critical / selected pins */}
                  {(isSelected || pt.severityLevel === 'red') && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: '-6px',
                        borderRadius: '50%',
                        backgroundColor: pinBg,
                        opacity: 0.4
                      }}
                      className="radar-ping"
                    />
                  )}

                  <div
                    style={{
                      width: isSelected ? '34px' : '28px',
                      height: isSelected ? '34px' : '28px',
                      borderRadius: '50% 50% 50% 4px',
                      transform: 'rotate(-45deg)',
                      backgroundColor: pinBg,
                      border: isSelected ? '3px solid #ffffff' : '2px solid rgba(255,255,255,0.85)',
                      boxShadow: isSelected ? '0 0 0 3px var(--color-accent-primary), 0 6px 16px rgba(0,0,0,0.45)' : '0 2px 8px rgba(0,0,0,0.3)',
                      display: 'grid',
                      placeItems: 'center',
                      transition: 'all var(--transition-fast)'
                    }}
                  >
                    <span style={{ transform: 'rotate(45deg)', color: '#ffffff', fontWeight: 'bold', fontSize: isSelected ? '13px' : '11px' }}>
                      {pinSymbol}
                    </span>
                  </div>
                </button>

                {/* Floating tooltip on hover */}
                {isHovered && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '100%',
                      left: '50%',
                      transform: 'translateX(-50%) translateY(-8px)',
                      backgroundColor: 'var(--color-bg-surface-elevated)',
                      color: 'var(--color-text-primary)',
                      border: '1px solid var(--color-border)',
                      padding: '5px 9px',
                      borderRadius: 'var(--radius-md)',
                      boxShadow: 'var(--shadow-md)',
                      whiteSpace: 'nowrap',
                      fontSize: '11px',
                      zIndex: 40,
                      pointerEvents: 'none'
                    }}
                  >
                    <div style={{ fontWeight: 'bold' }}>{pt.name}</div>
                    <div style={{ fontSize: '10px', color: 'var(--color-text-secondary)' }}>
                      {pt.property}: {pt.value}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Floating Map Legend (Bottom Left - inspired by Reference A) */}
          <div
            style={{
              position: 'absolute',
              left: '14px',
              bottom: '14px',
              backgroundColor: 'var(--color-bg-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              padding: '6px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              boxShadow: 'var(--shadow-md)',
              zIndex: 15,
              fontSize: '10px'
            }}
          >
            <div style={{ fontWeight: 'bold', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Tactical Legend
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ef4444' }} />
                Hazard / Submerged
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f59e0b' }} />
                Needs Reconfirmation
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10b981' }} />
                Active Shelter
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#0284c7' }} />
                Responder Unit
              </span>
            </div>
          </div>

          {/* Illustrative Map indicator (Bottom Right) */}
          <div
            style={{
              position: 'absolute',
              right: '14px',
              bottom: '14px',
              backgroundColor: 'var(--color-bg-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '3px 8px',
              fontSize: '10px',
              color: 'var(--color-text-muted)',
              zIndex: 15,
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <Info size={11} style={{ color: 'var(--color-accent-primary)' }} />
            <span>Illustrative Vector Map · Simulated Sensor Telemetry</span>
          </div>
        </div>
      ) : (
        /* Accessible Non-Map Tabular Alternative */
        <div className="card" style={{ padding: 'var(--space-3)' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Entity / Location</th>
                <th>Monitored Property</th>
                <th>Observed Condition</th>
                <th>Assessment Status</th>
                <th>Operational Directive</th>
              </tr>
            </thead>
            <tbody>
              {filteredFeatures.map((pt) => (
                <tr
                  key={pt.id}
                  onClick={() => onSelectFeature?.(pt.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <td style={{ fontWeight: 'bold' }}>{pt.name}</td>
                  <td>{pt.property}</td>
                  <td>{pt.value}</td>
                  <td>
                    <StatusBadge status={pt.status} />
                  </td>
                  <td style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                    {pt.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Selected Feature Info Bar */}
      {selectedFeature && (
        <div
          style={{
            padding: 'var(--space-3) var(--space-4)',
            backgroundColor: 'var(--color-bg-surface-subtle)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 'var(--font-size-xs)'
          }}
        >
          <div>
            <span style={{ color: 'var(--color-text-muted)' }}>Focused Map Target:</span>{' '}
            <strong style={{ color: 'var(--color-text-primary)' }}>{selectedFeature.name}</strong> —{' '}
            <span>{selectedFeature.property}: {selectedFeature.value}</span>
          </div>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => onSelectFeature?.(selectedFeature.id)}
          >
            <Eye size={12} />
            <span>Inspect Evidence</span>
          </button>
        </div>
      )}
    </div>
  );
};
