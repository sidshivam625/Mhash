import React, { useState } from 'react';
import { MapRendererProps, MapFeature } from './MapTypes';
import { StatusBadge } from '../../ui/StatusBadge';
import { Info } from 'lucide-react';

/**
 * SimulatedMapCanvas
 *
 * Renders an illustrative, synthetic disaster map model.
 * Decoupled from container controls and data ingestion so that a real
 * GIS renderer (e.g., Leaflet, Mapbox, OpenLayers) can replace it without rewriting pages.
 */
export const SimulatedMapCanvas: React.FC<MapRendererProps> = ({
  features,
  selectedFeatureId,
  onSelectFeature,
  mapMode,
  zoomLevel,
  height
}) => {
  const [hoveredFeature, setHoveredFeature] = useState<MapFeature | null>(null);

  const getMarkerColor = (f: MapFeature) => {
    switch (f.severityLevel) {
      case 'red':
        return '#ef4444';
      case 'amber':
        return '#f59e0b';
      case 'green':
        return '#10b981';
      case 'blue':
      default:
        return '#0ea5e9';
    }
  };

  return (
    <div
      style={{
        height,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: 'var(--map-bg)',
        borderRadius: 'var(--radius-md)',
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
      aria-label="Simulated cartography depicting coastal disaster features and evidence claims"
    >
      {/* Water Body Overlay */}
      <div
        style={{
          position: 'absolute',
          right: '-50px',
          top: '-40px',
          width: '48%',
          height: '140%',
          backgroundColor: 'var(--map-water-color)',
          transform: 'rotate(7deg)',
          borderLeft: mapMode === 'inundation' ? '2px solid #ef4444' : '2px solid #38bdf8',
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
            backgroundColor: 'rgba(239, 68, 68, 0.18)',
            border: '2px dashed #f87171',
            borderRadius: '60% 40% 70% 30% / 50% 60% 40% 50%',
            pointerEvents: 'none'
          }}
        >
          <span
            style={{
              position: 'absolute',
              right: '12px',
              top: '12px',
              fontSize: '10px',
              fontWeight: '600',
              color: '#f87171',
              backgroundColor: 'var(--color-bg-surface)',
              padding: '2px 6px',
              borderRadius: 'var(--radius-xs)',
              border: '1px solid rgba(239, 68, 68, 0.4)'
            }}
          >
            Estimated Surge Inundation Extent
          </span>
        </div>
      )}

      {/* Land Mass Contour */}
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

      {/* Primary Road Line (Route R-12) */}
      <div
        style={{
          position: 'absolute',
          left: '8%',
          top: '52%',
          width: '72%',
          height: '4px',
          backgroundColor: 'var(--map-road-color)',
          borderRadius: '2px',
          transform: 'rotate(-16deg)'
        }}
        title="Route R-12 Corridor"
      />

      {/* Secondary Feeder Road */}
      <div
        style={{
          position: 'absolute',
          left: '18%',
          top: '22%',
          width: '45%',
          height: '3px',
          backgroundColor: 'var(--map-road-color)',
          borderRadius: '2px',
          transform: 'rotate(28deg)'
        }}
      />

      {/* Coordinate & Grid Reference Readouts (Corner HUD) */}
      <div
        style={{
          position: 'absolute',
          left: '12px',
          top: '12px',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '4px 8px',
          fontSize: '11px',
          color: 'var(--color-text-secondary)',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          zIndex: 10
        }}
      >
        <span style={{ fontWeight: '600', color: 'var(--color-text-primary)' }}>Sector A / Coastal Grid 38N</span>
        <span className="mono" style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
          Extent: 38°15′N 140°55′E
        </span>
      </div>

      {/* Map Feature Markers */}
      {features.map((f) => {
        const isSelected = selectedFeatureId === f.id;
        const color = getMarkerColor(f);

        return (
          <div
            key={f.id}
            onClick={() => onSelectFeature?.(f.id)}
            onMouseEnter={() => setHoveredFeature(f)}
            onMouseLeave={() => setHoveredFeature(null)}
            style={{
              position: 'absolute',
              left: f.x,
              top: f.y,
              transform: 'translate(-50%, -50%)',
              cursor: 'pointer',
              zIndex: isSelected ? 30 : 20
            }}
          >
            {/* Visual Pin */}
            <div
              style={{
                width: isSelected ? '26px' : '20px',
                height: isSelected ? '26px' : '20px',
                borderRadius: '50%',
                backgroundColor: 'var(--color-bg-surface)',
                border: `2px solid ${color}`,
                boxShadow: isSelected ? `0 0 0 3px ${color}40` : 'var(--shadow-sm)',
                display: 'grid',
                placeItems: 'center',
                transition: 'all var(--transition-fast)'
              }}
            >
              <div
                style={{
                  width: isSelected ? '10px' : '7px',
                  height: isSelected ? '10px' : '7px',
                  borderRadius: '50%',
                  backgroundColor: color
                }}
              />
            </div>

            {/* Compact Marker Tag */}
            <div
              style={{
                position: 'absolute',
                top: '100%',
                left: '50%',
                transform: 'translateX(-50%)',
                marginTop: '4px',
                backgroundColor: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-xs)',
                padding: '1px 5px',
                fontSize: '10px',
                fontWeight: isSelected ? '600' : 'normal',
                color: isSelected ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                boxShadow: 'var(--shadow-xs)'
              }}
            >
              {f.name.split(' ')[0]} {f.name.split(' ')[1] || ''}
            </div>
          </div>
        );
      })}

      {/* Hover Tooltip */}
      {hoveredFeature && (
        <div
          style={{
            position: 'absolute',
            left: hoveredFeature.x,
            top: `calc(${hoveredFeature.y} - 52px)`,
            transform: 'translateX(-50%)',
            backgroundColor: 'var(--color-bg-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 10px',
            fontSize: '11px',
            boxShadow: 'var(--shadow-md)',
            zIndex: 40,
            pointerEvents: 'none',
            minWidth: '180px'
          }}
        >
          <div style={{ fontWeight: '600', color: 'var(--color-text-primary)' }}>{hoveredFeature.name}</div>
          <div style={{ color: 'var(--color-text-muted)', fontSize: '10px' }}>
            {hoveredFeature.property}: {hoveredFeature.value}
          </div>
          <div style={{ marginTop: '4px' }}>
            <StatusBadge status={hoveredFeature.status} size="sm" />
          </div>
        </div>
      )}

      {/* Bottom Status & Simulated Label Bar */}
      <div
        style={{
          position: 'absolute',
          left: '12px',
          bottom: '12px',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '4px 8px',
          fontSize: '10px',
          color: 'var(--color-text-muted)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          zIndex: 10
        }}
      >
        <Info size={12} style={{ color: 'var(--color-accent-primary)' }} />
        <span>
          <strong>Simulated Model</strong> — Illustrative Cartography (Replaceable GIS Viewport)
        </span>
      </div>

      {/* Telemetry Legend */}
      <div
        style={{
          position: 'absolute',
          right: '12px',
          bottom: '12px',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-sm)',
          padding: '4px 10px',
          fontSize: '10px',
          color: 'var(--color-text-secondary)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          zIndex: 10
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#ef4444' }} />
          Hazard / Conflict
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#f59e0b' }} />
          Needs Recheck
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#10b981' }} />
          Supported
        </span>
      </div>
    </div>
  );
};
