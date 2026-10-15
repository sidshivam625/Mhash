import React, { useState, useRef } from 'react';
import { Layers, List, ZoomIn, ZoomOut, Compass, Eye, Globe } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import { MapLibreCanvas } from './map/MapLibreCanvas';
import { SimulatedMapCanvas } from './map/SimulatedMapCanvas';
import { MapFeature, MapLayerMode, MapFeatureFilter, MapController } from './map/MapTypes';

export type { MapFeature, MapLayerMode, MapFeatureFilter };

export const MOCK_MAP_FEATURES: MapFeature[] = [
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
    details: 'Reported passable prior to 10:20 water surge. Requires fresh field reconfirmation.',
    coordinates: [141.285, 38.420],
    isSyntheticLocation: true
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
    details: 'Multiple active bulletin revisions without explicit revocation chain.',
    coordinates: [141.320, 38.440],
    isSyntheticLocation: true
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
    details: 'Direct coordinator headcount confirms 18 beds available. Road passability to site is separate.',
    coordinates: [141.250, 38.445],
    isSyntheticLocation: true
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
    details: 'Telemetry ST-99 reports deck overtopped; physical barrier verification active.',
    coordinates: [141.305, 38.415],
    isSyntheticLocation: true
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
    details: 'SCADA heartbeat missed for 22 min. Last known state: Feeder 2 tripped.',
    coordinates: [141.265, 38.455],
    isSyntheticLocation: true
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
    details: 'Assigned to verify physical barrier status on west bridgehead.',
    coordinates: [141.295, 38.418],
    isSyntheticLocation: true
  }
];

export interface IllustrativeMapPanelProps {
  onSelectFeature?: (featureId: string) => void;
  selectedFeatureId?: string | null;
  height?: string;
  showLayers?: boolean;
  features?: MapFeature[];
}

export const IllustrativeMapPanel: React.FC<IllustrativeMapPanelProps> = ({
  onSelectFeature,
  selectedFeatureId,
  height = '500px',
  showLayers = true,
  features = MOCK_MAP_FEATURES
}) => {
  const [mapMode, setMapMode] = useState<MapLayerMode>('terrain');
  const [lastBaseMode, setLastBaseMode] = useState<'terrain' | 'satellite'>('terrain');
  const [activeFilter, setActiveFilter] = useState<MapFeatureFilter>('all');
  const [viewFormat, setViewFormat] = useState<'map' | 'list'>('map');
  const [rendererEngine, setRendererEngine] = useState<'maplibre' | 'simulated'>('maplibre');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [engineFallbackNotice, setEngineFallbackNotice] = useState<string | null>(null);

  const mapControllerRef = useRef<MapController | null>(null);
  const currentGisZoomRef = useRef<number>(11.5);

  const handleZoomIn = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.zoomIn();
      const z = mapControllerRef.current.getZoom();
      currentGisZoomRef.current = z;
      setZoomLevel(Math.min(Math.max(1.0 + (z - 11.5) * 0.1, 0.85), 1.45));
    } else {
      setZoomLevel((z) => Math.min(z + 0.15, 1.45));
    }
  };

  const handleZoomOut = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.zoomOut();
      const z = mapControllerRef.current.getZoom();
      currentGisZoomRef.current = z;
      setZoomLevel(Math.min(Math.max(1.0 + (z - 11.5) * 0.1, 0.85), 1.45));
    } else {
      setZoomLevel((z) => Math.max(z - 0.15, 0.85));
    }
  };

  const handleResetView = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.resetView();
      currentGisZoomRef.current = 11.5;
    }
    setZoomLevel(1);
  };

  const selectedFeature = features.find((f) => f.id === selectedFeatureId);

  const filteredFeatures = features.filter((f) => {
    if (activeFilter === 'shelters') return f.type === 'shelter';
    if (activeFilter === 'hazards') return f.type === 'hazard';
    if (activeFilter === 'roads') return f.type === 'road';
    return true;
  });

  const handleMapError = (error: Error) => {
    console.warn('MapLibre GL reported error, fallback enabled:', error.message);
    setEngineFallbackNotice('Tile network unreachable. Fallback to vector model enabled.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {/* Restrained Map Header & Controls Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
          paddingBottom: '2px'
        }}
      >
        {/* Layer Mode & Feature Filter Segmented Controls */}
        {showLayers && (
          <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Base Layer Switcher */}
            <div
              style={{
                display: 'flex',
                gap: '1px',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                padding: '2px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)'
              }}
            >
              <button
                onClick={() => {
                  setLastBaseMode('terrain');
                  setMapMode('terrain');
                }}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: mapMode === 'terrain' ? '600' : 'normal',
                  backgroundColor: mapMode === 'terrain' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: mapMode === 'terrain' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  border: mapMode === 'terrain' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Terrain
              </button>
              <button
                onClick={() => {
                  setLastBaseMode('satellite');
                  setMapMode('satellite');
                }}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: mapMode === 'satellite' ? '600' : 'normal',
                  backgroundColor: mapMode === 'satellite' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: mapMode === 'satellite' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  border: mapMode === 'satellite' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Satellite
              </button>
              <button
                onClick={() => {
                  setMapMode((prev) => (prev === 'inundation' ? lastBaseMode : 'inundation'));
                }}
                title={mapMode === 'inundation' ? 'Click to toggle off surge overlay' : 'Toggle coastal water surge hazard overlay'}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: mapMode === 'inundation' ? '600' : 'normal',
                  backgroundColor: mapMode === 'inundation' ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                  color: mapMode === 'inundation' ? '#ef4444' : 'var(--color-text-secondary)',
                  border: mapMode === 'inundation' ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid transparent',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                {mapMode === 'inundation' && (
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#ef4444' }} />
                )}
                Surge Zone
              </button>
            </div>

            {/* Feature Filter Switcher */}
            <div
              style={{
                display: 'flex',
                gap: '1px',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                padding: '2px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)'
              }}
            >
              <button
                onClick={() => setActiveFilter('all')}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: activeFilter === 'all' ? '600' : 'normal',
                  backgroundColor: activeFilter === 'all' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: activeFilter === 'all' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  border: activeFilter === 'all' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                All Features ({features.length})
              </button>
              <button
                onClick={() => setActiveFilter('shelters')}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: activeFilter === 'shelters' ? '600' : 'normal',
                  backgroundColor: activeFilter === 'shelters' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: activeFilter === 'shelters' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  border: activeFilter === 'shelters' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Shelters
              </button>
              <button
                onClick={() => setActiveFilter('hazards')}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: activeFilter === 'hazards' ? '600' : 'normal',
                  backgroundColor: activeFilter === 'hazards' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: activeFilter === 'hazards' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  border: activeFilter === 'hazards' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Hazards
              </button>
              <button
                onClick={() => setActiveFilter('roads')}
                style={{
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  fontWeight: activeFilter === 'roads' ? '600' : 'normal',
                  backgroundColor: activeFilter === 'roads' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                  color: activeFilter === 'roads' ? 'var(--color-text-primary)' : 'var(--color-text-muted)',
                  border: activeFilter === 'roads' ? '1px solid var(--color-border)' : '1px solid transparent',
                  cursor: 'pointer'
                }}
              >
                Roads
              </button>
            </div>
          </div>
        )}

        {/* View Toggle, Engine Selector & Zoom Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          {/* Renderer Engine Selector (MapLibre GIS vs Simulated Vector Model) */}
          <div
            style={{
              display: 'flex',
              gap: '1px',
              backgroundColor: 'var(--color-bg-surface-subtle)',
              padding: '2px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)'
            }}
          >
            <button
              onClick={() => setRendererEngine('maplibre')}
              style={{
                padding: '3px 8px',
                borderRadius: 'var(--radius-xs)',
                fontSize: '11px',
                fontWeight: rendererEngine === 'maplibre' ? '600' : 'normal',
                backgroundColor: rendererEngine === 'maplibre' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                color: rendererEngine === 'maplibre' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                border: rendererEngine === 'maplibre' ? '1px solid var(--color-border)' : '1px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
              title="MapLibre GL Interactive GIS View"
            >
              <Globe size={11} />
              <span>MapLibre GIS</span>
            </button>
            <button
              onClick={() => {
                if (mapControllerRef.current) {
                  const z = mapControllerRef.current.getZoom();
                  setZoomLevel(Math.min(Math.max(1.0 + (z - 11.5) * 0.1, 0.85), 1.45));
                }
                setRendererEngine('simulated');
              }}
              style={{
                padding: '3px 8px',
                borderRadius: 'var(--radius-xs)',
                fontSize: '11px',
                fontWeight: rendererEngine === 'simulated' ? '600' : 'normal',
                backgroundColor: rendererEngine === 'simulated' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                color: rendererEngine === 'simulated' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                border: rendererEngine === 'simulated' ? '1px solid var(--color-border)' : '1px solid transparent',
                cursor: 'pointer'
              }}
              title="Synthetic Vector Wireframe View"
            >
              <span>Vector</span>
            </button>
          </div>

          {/* Zoom Buttons (Operates active MapLibre GIS or Simulated renderer) */}
          {viewFormat === 'map' && (
            <div
              style={{
                display: 'flex',
                gap: '1px',
                backgroundColor: 'var(--color-bg-surface-subtle)',
                padding: '2px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)'
              }}
            >
              <button
                onClick={handleZoomIn}
                style={{
                  padding: '3px 6px',
                  borderRadius: 'var(--radius-xs)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer'
                }}
                title="Zoom In"
                aria-label="Zoom in"
              >
                <ZoomIn size={13} />
              </button>
              <button
                onClick={handleZoomOut}
                style={{
                  padding: '3px 6px',
                  borderRadius: 'var(--radius-xs)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer'
                }}
                title="Zoom Out"
                aria-label="Zoom out"
              >
                <ZoomOut size={13} />
              </button>
              <button
                onClick={handleResetView}
                style={{
                  padding: '3px 6px',
                  borderRadius: 'var(--radius-xs)',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--color-text-muted)',
                  cursor: 'pointer'
                }}
                title="Reset View"
                aria-label="Reset viewport"
              >
                <Compass size={13} />
              </button>
            </div>
          )}

          {/* Accessible Table Fallback Toggle */}
          <div
            style={{
              display: 'flex',
              gap: '1px',
              backgroundColor: 'var(--color-bg-surface-subtle)',
              padding: '2px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border)'
            }}
          >
            <button
              onClick={() => setViewFormat('map')}
              style={{
                padding: '3px 8px',
                borderRadius: 'var(--radius-xs)',
                fontSize: '11px',
                fontWeight: viewFormat === 'map' ? '600' : 'normal',
                backgroundColor: viewFormat === 'map' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                color: viewFormat === 'map' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                border: viewFormat === 'map' ? '1px solid var(--color-border)' : '1px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
              aria-label="Map spatial view"
            >
              <Layers size={12} />
              <span>Map View</span>
            </button>
            <button
              onClick={() => setViewFormat('list')}
              style={{
                padding: '3px 8px',
                borderRadius: 'var(--radius-xs)',
                fontSize: '11px',
                fontWeight: viewFormat === 'list' ? '600' : 'normal',
                backgroundColor: viewFormat === 'list' ? 'var(--color-bg-surface-elevated)' : 'transparent',
                color: viewFormat === 'list' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                border: viewFormat === 'list' ? '1px solid var(--color-border)' : '1px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
              aria-label="Accessible list view"
            >
              <List size={12} />
              <span>Accessible Table</span>
            </button>
          </div>
        </div>
      </div>

      {engineFallbackNotice && (
        <div
          style={{
            padding: '4px 10px',
            backgroundColor: 'var(--status-ageing-bg)',
            border: '1px solid var(--status-ageing-border)',
            borderRadius: 'var(--radius-xs)',
            fontSize: '11px',
            color: 'var(--status-ageing-text)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <span>{engineFallbackNotice}</span>
          <button
            onClick={() => setEngineFallbackNotice(null)}
            style={{ fontSize: '10px', border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', fontWeight: 'bold' }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Viewport: MapLibre GIS vs Simulated Vector vs Accessible Table */}
      {viewFormat === 'map' ? (
        rendererEngine === 'maplibre' ? (
          <MapLibreCanvas
            features={filteredFeatures}
            selectedFeatureId={selectedFeatureId}
            onSelectFeature={onSelectFeature}
            mapMode={mapMode}
            zoomLevel={zoomLevel}
            height={height}
            onMapError={handleMapError}
            onControllerReady={(controller) => {
              mapControllerRef.current = controller;
            }}
            onZoomChange={(zoom) => {
              currentGisZoomRef.current = zoom;
              setZoomLevel(Math.min(Math.max(1.0 + (zoom - 11.5) * 0.1, 0.85), 1.45));
            }}
          />
        ) : (
          <SimulatedMapCanvas
            features={filteredFeatures}
            selectedFeatureId={selectedFeatureId}
            onSelectFeature={onSelectFeature}
            mapMode={mapMode}
            zoomLevel={zoomLevel}
            height={height}
          />
        )
      ) : (
        /* Accessible Non-Map Tabular Fallback */
        <div className="card" style={{ padding: '0', borderRadius: 'var(--radius-md)' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Entity / Feature</th>
                <th>Monitored Property</th>
                <th>Observed Condition</th>
                <th>Assessment Status</th>
                <th>Coordinates</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {filteredFeatures.map((pt) => (
                <tr
                  key={pt.id}
                  onClick={() => onSelectFeature?.(pt.id)}
                  style={{
                    cursor: 'pointer',
                    backgroundColor: selectedFeatureId === pt.id ? 'var(--color-accent-primary-subtle)' : undefined
                  }}
                >
                  <td style={{ fontWeight: '600' }}>{pt.name}</td>
                  <td>{pt.property}</td>
                  <td>{pt.value}</td>
                  <td>
                    <StatusBadge status={pt.status} size="sm" />
                  </td>
                  <td className="mono" style={{ fontSize: '11px' }}>
                    {pt.coordinates ? `${pt.coordinates[1].toFixed(3)}°N, ${pt.coordinates[0].toFixed(3)}°E` : 'Simulated'}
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
            padding: 'var(--space-2) var(--space-3)',
            backgroundColor: 'var(--color-bg-surface)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 'var(--font-size-xs)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ color: 'var(--color-text-muted)' }}>Focused Map Entity:</span>
            <strong style={{ color: 'var(--color-text-primary)' }}>{selectedFeature.name}</strong>
            <span style={{ color: 'var(--color-text-secondary)' }}>
              ({selectedFeature.property}: {selectedFeature.value})
            </span>
            {selectedFeature.coordinates && (
              <span className="mono" style={{ fontSize: '10px', color: 'var(--color-text-muted)' }}>
                [{selectedFeature.coordinates[1]}°N, {selectedFeature.coordinates[0]}°E]
              </span>
            )}
          </div>
          <button
            className="btn btn-sm"
            onClick={() => onSelectFeature?.(selectedFeature.id)}
            style={{ padding: '3px 8px', fontSize: '11px' }}
          >
            <Eye size={12} />
            <span>Inspect Evidence</span>
          </button>
        </div>
      )}
    </div>
  );
};
