import React, { useState, useRef } from 'react';
import { Layers, List, ZoomIn, ZoomOut, Compass, Eye, Globe, MapPinOff } from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import { MapLibreCanvas } from './map/MapLibreCanvas';
import { SimulatedMapCanvas } from './map/SimulatedMapCanvas';
import { MapFeature, MapLayerMode, MapFeatureFilter, MapController } from './map/MapTypes';
import { MOCK_TOHOKU_MAP_FEATURES, getIncidentMapConfig } from './map/incidentMapData';
import { useIncident } from '../../app/context/IncidentContext';

export type { MapFeature, MapLayerMode, MapFeatureFilter };
export const MOCK_MAP_FEATURES = MOCK_TOHOKU_MAP_FEATURES;

export interface IllustrativeMapPanelProps {
  onSelectFeature?: (featureId: string) => void;
  selectedFeatureId?: string | null;
  height?: string;
  showLayers?: boolean;
  features?: MapFeature[];
  incidentId?: string;
}

export const IllustrativeMapPanel: React.FC<IllustrativeMapPanelProps> = ({
  onSelectFeature,
  selectedFeatureId,
  height = '500px',
  showLayers = true,
  features,
  incidentId
}) => {
  const { selectedIncidentId: contextIncidentId, selectedIncident } = useIncident();
  const activeIncidentId = incidentId || contextIncidentId || 'inc-tohk-01';
  const mapConfig = getIncidentMapConfig(activeIncidentId);

  const activeFeatures = features !== undefined ? features : mapConfig.features;

  const [mapMode, setMapMode] = useState<MapLayerMode>('terrain');
  const [lastBaseMode, setLastBaseMode] = useState<'terrain' | 'satellite'>('terrain');
  const [activeFilter, setActiveFilter] = useState<MapFeatureFilter>('all');
  const [viewFormat, setViewFormat] = useState<'map' | 'list'>('map');
  const [rendererEngine, setRendererEngine] = useState<'maplibre' | 'simulated'>('maplibre');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [engineFallbackNotice, setEngineFallbackNotice] = useState<string | null>(null);

  const mapControllerRef = useRef<MapController | null>(null);
  const currentGisZoomRef = useRef<number>(mapConfig.zoom);

  const handleZoomIn = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.zoomIn();
      const z = mapControllerRef.current.getZoom();
      currentGisZoomRef.current = z;
      setZoomLevel(Math.min(Math.max(1.0 + (z - mapConfig.zoom) * 0.1, 0.85), 1.45));
    } else {
      setZoomLevel((z) => Math.min(z + 0.15, 1.45));
    }
  };

  const handleZoomOut = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.zoomOut();
      const z = mapControllerRef.current.getZoom();
      currentGisZoomRef.current = z;
      setZoomLevel(Math.min(Math.max(1.0 + (z - mapConfig.zoom) * 0.1, 0.85), 1.45));
    } else {
      setZoomLevel((z) => Math.max(z - 0.15, 0.85));
    }
  };

  const handleResetView = () => {
    if (rendererEngine === 'maplibre' && mapControllerRef.current) {
      mapControllerRef.current.resetView();
      currentGisZoomRef.current = mapConfig.zoom;
    }
    setZoomLevel(1);
  };

  const selectedFeature = activeFeatures.find((f) => f.id === selectedFeatureId);

  const filteredFeatures = activeFeatures.filter((f) => {
    if (activeFilter === 'shelters') return f.type === 'shelter';
    if (activeFilter === 'hazards') return f.type === 'hazard';
    if (activeFilter === 'roads') return f.type === 'road';
    return true;
  });

  const handleMapError = (error: Error) => {
    console.warn('MapLibre GL reported error, fallback enabled:', error.message);
    setEngineFallbackNotice('Tile network unreachable. Fallback to vector model enabled.');
  };

  if (!mapConfig.hasGeographicData) {
    return (
      <div
        style={{
          minHeight: height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg-surface-subtle)',
          border: '1px dashed var(--color-border)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-6)',
          textAlign: 'center',
          gap: 'var(--space-3)'
        }}
      >
        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-bg-surface)',
            border: '1px solid var(--color-border)',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--color-text-muted)'
          }}
        >
          <MapPinOff size={26} />
        </div>
        <div>
          <h3 style={{ fontSize: 'var(--font-size-md)', fontWeight: 'bold', color: 'var(--color-text-primary)', margin: 0 }}>
            No Geographic Data Available for this Incident
          </h3>
          <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', maxWidth: '440px', margin: '6px auto 0' }}>
            No GIS coordinates, boundary polygons, or spatial evidence markers are registered for <strong>{selectedIncident?.title || activeIncidentId}</strong>.
          </p>
        </div>
        <span
          style={{
            fontSize: '11px',
            padding: '3px 10px',
            borderRadius: 'var(--radius-xs)',
            backgroundColor: '#f1f5f9',
            color: '#475569',
            border: '1px solid #cbd5e1',
            fontWeight: '600'
          }}
        >
          DATASET SPECIFICATION: NO SPATIAL LAYERS CONFIGURED
        </span>
      </div>
    );
  }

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
                title={mapMode === 'inundation' ? 'Click to toggle off overlay' : (activeIncidentId === 'florence_2018' ? 'Toggle Florence staleness sector polygons' : 'Toggle coastal water surge hazard overlay')}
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
                {activeIncidentId === 'florence_2018' ? 'Staleness Sectors' : 'Surge Zone'}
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
                All Features ({activeFeatures.length})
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
            key={`maplibre-${activeIncidentId}`}
            incidentId={activeIncidentId}
            center={mapConfig.center}
            initialZoom={mapConfig.zoom}
            stalenessCells={mapConfig.stalenessCells}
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
              setZoomLevel(Math.min(Math.max(1.0 + (zoom - mapConfig.zoom) * 0.1, 0.85), 1.45));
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
                    {pt.coordinates
                      ? `${Math.abs(pt.coordinates[1]).toFixed(3)}°${pt.coordinates[1] >= 0 ? 'N' : 'S'}, ${Math.abs(pt.coordinates[0]).toFixed(3)}°${pt.coordinates[0] >= 0 ? 'E' : 'W'}`
                      : 'Simulated'}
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
                [{Math.abs(selectedFeature.coordinates[1]).toFixed(3)}°{selectedFeature.coordinates[1] >= 0 ? 'N' : 'S'}, {Math.abs(selectedFeature.coordinates[0]).toFixed(3)}°{selectedFeature.coordinates[0] >= 0 ? 'E' : 'W'}]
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
