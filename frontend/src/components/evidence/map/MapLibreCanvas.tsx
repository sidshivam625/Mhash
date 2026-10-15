import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapRendererProps, MapFeature, MapLayerMode } from './MapTypes';
import { getBasemapStyle, TOHOKU_INUNDATION_SURGE_POLYGON, TOHOKU_ROUTE_R12_CORRIDOR } from './basemapStyles';
import { createFlorenceStalenessGeoJson, MOCK_FLORENCE_STALENESS_CELLS } from './incidentMapData';
import { useTheme } from '../../../app/context/ThemeContext';
import { AlertTriangle, Info, RefreshCw } from 'lucide-react';

/**
 * MapLibreCanvas
 *
 * Dedicated interactive GIS map renderer powered by MapLibre GL JS.
 * Conforms to the standard MapRendererProps interface so it can be swapped or tested modularly.
 * Fully incident-aware: automatically adapts geographic center, zoom, bounds, markers,
 * and vector layers (Tōhoku Inundation vs Hurricane Florence Staleness).
 */
export const MapLibreCanvas: React.FC<MapRendererProps> = ({
  features,
  selectedFeatureId,
  onSelectFeature,
  mapMode,
  zoomLevel,
  height,
  onMapError,
  onControllerReady,
  onZoomChange,
  incidentId = 'inc-tohk-01',
  center,
  initialZoom,
  stalenessCells
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const { resolvedTheme } = useTheme();

  const [mapLoaded, setMapLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Track the underlying base layer (terrain vs satellite) so Surge Zone acts as an overlay
  const lastBaseLayerRef = useRef<'terrain' | 'satellite'>('terrain');
  if (mapMode === 'terrain' || mapMode === 'satellite') {
    lastBaseLayerRef.current = mapMode;
  }

  const isFlorence = incidentId === 'florence_2018';
  // Coordinate centers per incident
  const defaultCenter: [number, number] = center || (isFlorence ? [-77.4, 34.45] : [141.295, 38.425]);
  const defaultZoom = initialZoom || (isFlorence ? 7.6 : 11.5);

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

  // Helper to ensure GeoJSON hazard and corridor layers exist and match active mode and incident
  const ensureCustomLayers = useCallback((map: maplibregl.Map, currentMode: MapLayerMode) => {
    try {
      if (!map.isStyleLoaded()) return;

      if (incidentId === 'florence_2018') {
        // 1. Clean up Tohoku layers if present
        if (map.getLayer('inundation-fill')) map.removeLayer('inundation-fill');
        if (map.getLayer('inundation-outline')) map.removeLayer('inundation-outline');
        if (map.getSource('inundation-source')) map.removeSource('inundation-source');
        if (map.getLayer('route-line')) map.removeLayer('route-line');
        if (map.getSource('route-source')) map.removeSource('route-source');

        // 2. Add Florence Staleness Sector Polygon Layers
        const geojsonData = createFlorenceStalenessGeoJson(stalenessCells || MOCK_FLORENCE_STALENESS_CELLS);
        const existingSource = map.getSource('florence-staleness-source') as maplibregl.GeoJSONSource | undefined;
        if (existingSource) {
          existingSource.setData(geojsonData);
        } else {
          map.addSource('florence-staleness-source', {
            type: 'geojson',
            data: geojsonData
          });
        }

        const isSurgeActive = currentMode === 'inundation';

        if (!map.getLayer('florence-staleness-fills')) {
          map.addLayer({
            id: 'florence-staleness-fills',
            type: 'fill',
            source: 'florence-staleness-source',
            paint: {
              'fill-color': ['get', 'fillColor'],
              'fill-opacity': isSurgeActive ? 0.55 : 0.32
            }
          });
        } else {
          map.setPaintProperty('florence-staleness-fills', 'fill-color', ['get', 'fillColor']);
          map.setPaintProperty('florence-staleness-fills', 'fill-opacity', isSurgeActive ? 0.55 : 0.32);
        }

        if (!map.getLayer('florence-staleness-lines')) {
          map.addLayer({
            id: 'florence-staleness-lines',
            type: 'line',
            source: 'florence-staleness-source',
            paint: {
              'line-color': ['get', 'borderColor'],
              'line-width': ['get', 'borderWidth'],
              'line-dasharray': [3, 2]
            }
          });
        }
      } else {
        // 1. Clean up Florence layers if present
        if (map.getLayer('florence-staleness-fills')) map.removeLayer('florence-staleness-fills');
        if (map.getLayer('florence-staleness-lines')) map.removeLayer('florence-staleness-lines');
        if (map.getSource('florence-staleness-source')) map.removeSource('florence-staleness-source');

        // 2. Add Tohoku Inundation Surge Polygon & Route R-12
        if (!map.getSource('inundation-source')) {
          map.addSource('inundation-source', {
            type: 'geojson',
            data: TOHOKU_INUNDATION_SURGE_POLYGON
          });
        }

        const isSurgeActive = currentMode === 'inundation';

        if (!map.getLayer('inundation-fill')) {
          map.addLayer({
            id: 'inundation-fill',
            type: 'fill',
            source: 'inundation-source',
            paint: {
              'fill-color': '#ef4444',
              'fill-opacity': isSurgeActive ? 0.42 : 0.12
            }
          });
        } else {
          map.setPaintProperty('inundation-fill', 'fill-opacity', isSurgeActive ? 0.42 : 0.12);
        }

        if (!map.getLayer('inundation-outline')) {
          map.addLayer({
            id: 'inundation-outline',
            type: 'line',
            source: 'inundation-source',
            paint: {
              'line-color': '#f87171',
              'line-width': isSurgeActive ? 2.5 : 1.5,
              'line-dasharray': [3, 2]
            }
          });
        } else {
          map.setPaintProperty('inundation-outline', 'line-width', isSurgeActive ? 2.5 : 1.5);
        }

        if (!map.getSource('route-source')) {
          map.addSource('route-source', {
            type: 'geojson',
            data: TOHOKU_ROUTE_R12_CORRIDOR
          });
        }

        if (!map.getLayer('route-line')) {
          map.addLayer({
            id: 'route-line',
            type: 'line',
            source: 'route-source',
            paint: {
              'line-color': '#38bdf8',
              'line-width': 3,
              'line-opacity': 0.85
            }
          });
        }

        if (isSurgeActive) {
          // Focus camera on Tohoku coastal surge zone
          map.easeTo({ center: [141.31, 38.43], zoom: 11.6, duration: 600 });
        }
      }
    } catch (e) {
      console.warn('Notice configuring GeoJSON layers:', e);
    }
  }, [incidentId, stalenessCells]);

  // 1. Initialize MapLibre instance
  useEffect(() => {
    if (!mapContainerRef.current) return;

    let mapInstance: maplibregl.Map;

    try {
      const initialStyle = getBasemapStyle(mapMode, resolvedTheme, lastBaseLayerRef.current);

      mapInstance = new maplibregl.Map({
        container: mapContainerRef.current,
        style: initialStyle,
        center: defaultCenter,
        zoom: defaultZoom,
        attributionControl: false // Custom attribution placed for responsive fit
      });

      mapInstance.on('load', () => {
        setMapLoaded(true);
        setHasError(false);
        ensureCustomLayers(mapInstance, mapMode);
      });

      mapInstance.on('zoomend', () => {
        if (mapRef.current) {
          onZoomChange?.(mapRef.current.getZoom());
        }
      });

      mapInstance.on('error', (e: maplibregl.ErrorEvent) => {
        // Log error but avoid crashing the application
        console.warn('MapLibre GL tile or style notice:', e.error?.message || e);
        if (e.error && !mapLoaded) {
          setHasError(true);
          setErrorMessage(e.error.message || 'Unable to connect to tile service.');
          onMapError?.(new Error(e.error.message || 'Unable to connect to tile service.'));
        }
      });

      mapRef.current = mapInstance;
    } catch (err: unknown) {
      console.error('Failed to initialize MapLibre GL:', err);
      setHasError(true);
      setErrorMessage(err instanceof Error ? err.message : 'Map initialization error');
    }

    // ResizeObserver ensures map adjusts whenever container width changes (e.g., drawer opens)
    const resizeObserver = new ResizeObserver(() => {
      if (mapRef.current) {
        mapRef.current.resize();
      }
    });

    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // 2. React to basemap mode or theme changes dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    try {
      if (mapMode === 'terrain' || mapMode === 'satellite') {
        lastBaseLayerRef.current = mapMode;
      }

      const nextStyle = getBasemapStyle(mapMode, resolvedTheme, lastBaseLayerRef.current);
      map.setStyle(nextStyle);

      // Re-add GeoJSON layers when style finishes reloading
      map.once('styledata', () => {
        ensureCustomLayers(map, mapMode);
      });
    } catch (err) {
      console.warn('Failed to switch MapLibre basemap style:', err);
    }
  }, [mapMode, resolvedTheme, mapLoaded, ensureCustomLayers]);

  // 3. Expose map controller for parent Zoom In / Out / Reset View actions
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) {
      onControllerReady?.(null);
      return;
    }
    const map = mapRef.current;
    const controller = {
      zoomIn: () => {
        map.zoomIn({ duration: 250 });
      },
      zoomOut: () => {
        map.zoomOut({ duration: 250 });
      },
      resetView: () => {
        map.flyTo({ center: defaultCenter, zoom: defaultZoom, pitch: 0, bearing: 0, duration: 500 });
      },
      getZoom: () => (mapRef.current ? mapRef.current.getZoom() : defaultZoom)
    };
    onControllerReady?.(controller);
    return () => {
      onControllerReady?.(null);
    };
  }, [mapLoaded, onControllerReady, defaultCenter, defaultZoom]);

  // 4. Update camera and custom layers when incident context or center changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    map.flyTo({ center: defaultCenter, zoom: defaultZoom, duration: 500 });

    if (map.isStyleLoaded()) {
      ensureCustomLayers(map, mapMode);
    }
    renderMarkers();
  }, [incidentId, defaultCenter, defaultZoom, mapLoaded, ensureCustomLayers, mapMode]);

  // 5. React to zoomLevel prop when controller is not passed
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || onControllerReady) return;
    map.zoomTo(defaultZoom * zoomLevel, { duration: 300 });
  }, [zoomLevel, mapLoaded, onControllerReady, defaultZoom]);

  // 6. Render and update interactive feature markers
  const renderMarkers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear existing markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    features.forEach((f) => {
      // If coordinates are missing, provide simulated placement within active incident bounds
      const fallbackLng = isFlorence ? -77.4 : 141.285;
      const fallbackLat = isFlorence ? 34.45 : 38.42;
      const coords: [number, number] = f.coordinates || [
        fallbackLng + (parseFloat(f.x) || 50) * (isFlorence ? 0.008 : 0.0012) - (isFlorence ? 0.2 : 0.06),
        fallbackLat + (parseFloat(f.y) || 50) * (isFlorence ? 0.006 : 0.0008) - (isFlorence ? 0.15 : 0.04)
      ];

      const isSelected = selectedFeatureId === f.id;
      const color = getMarkerColor(f);

      // Create custom DOM Marker element
      const el = document.createElement('div');
      el.className = 'signal-map-marker';
      el.style.cursor = 'pointer';
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.alignItems = 'center';
      el.style.transition = 'transform 180ms ease';

      // Pin circle
      const pin = document.createElement('div');
      pin.style.width = isSelected ? '26px' : '20px';
      pin.style.height = isSelected ? '26px' : '20px';
      pin.style.borderRadius = '50%';
      pin.style.backgroundColor = 'var(--color-bg-surface)';
      pin.style.border = `2px solid ${color}`;
      pin.style.boxShadow = isSelected ? `0 0 0 4px ${color}45` : '0 2px 6px rgba(0,0,0,0.3)';
      pin.style.display = 'grid';
      pin.style.placeItems = 'center';

      const dot = document.createElement('div');
      dot.style.width = isSelected ? '10px' : '7px';
      dot.style.height = isSelected ? '10px' : '7px';
      dot.style.borderRadius = '50%';
      dot.style.backgroundColor = color;
      pin.appendChild(dot);

      // Label tag
      const label = document.createElement('div');
      label.style.marginTop = '2px';
      label.style.backgroundColor = 'var(--color-bg-surface)';
      label.style.border = '1px solid var(--color-border)';
      label.style.borderRadius = '4px';
      label.style.padding = '1px 5px';
      label.style.fontSize = '10px';
      label.style.fontWeight = isSelected ? '700' : '500';
      label.style.color = 'var(--color-text-primary)';
      label.style.whiteSpace = 'nowrap';
      label.style.boxShadow = '0 1px 3px rgba(0,0,0,0.2)';
      label.innerText = f.name.split(' ')[0] + ' ' + (f.name.split(' ')[1] || '');

      el.appendChild(pin);
      el.appendChild(label);

      // Popup on hover
      const popup = new maplibregl.Popup({ offset: 25, closeButton: false, closeOnClick: false }).setHTML(`
        <div style="font-family: var(--font-family-base); font-size: 11px; padding: 2px;">
          <div style="font-weight: 700; color: var(--color-text-primary); margin-bottom: 2px;">${f.name}</div>
          <div style="color: var(--color-text-muted); font-size: 10px;">${f.property}: ${f.value}</div>
          <div style="margin-top: 4px; display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 600; background: ${color}20; color: ${color};">
            ${f.status.toUpperCase()}
          </div>
          ${f.isSyntheticLocation ? '<div style="margin-top: 4px; font-size: 9px; color: #f59e0b;">* Synthetic Demo Placement</div>' : ''}
        </div>
      `);

      el.addEventListener('mouseenter', () => popup.addTo(map));
      el.addEventListener('mouseleave', () => popup.remove());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectFeature?.(f.id);
        map.flyTo({ center: coords, zoom: Math.max(map.getZoom(), isFlorence ? 9.5 : 12), duration: 500 });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [features, selectedFeatureId, onSelectFeature, isFlorence, defaultCenter]);

  // Update markers whenever features or selection changes
  useEffect(() => {
    if (mapLoaded) {
      renderMarkers();
    }
  }, [mapLoaded, renderMarkers]);

  // Handle selected feature focus
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedFeatureId) return;

    const selected = features.find((f) => f.id === selectedFeatureId);
    if (selected && selected.coordinates) {
      map.flyTo({ center: selected.coordinates, zoom: Math.max(map.getZoom(), 12.2), duration: 600 });
    }
  }, [selectedFeatureId, features]);

  const handleRetry = () => {
    setHasError(false);
    setErrorMessage(null);
    if (mapRef.current) {
      mapRef.current.setStyle(getBasemapStyle(mapMode, resolvedTheme, lastBaseLayerRef.current));
    }
  };

  return (
    <div
      style={{
        height,
        position: 'relative',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        border: '1px solid var(--color-border)',
        backgroundColor: 'var(--map-bg)'
      }}
    >
      {/* MapLibre DOM Mount Container */}
      <div
        ref={mapContainerRef}
        style={{
          width: '100%',
          height: '100%'
        }}
      />

      {/* Error / Offline Notice Overlay */}
      {hasError && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: 'rgba(7, 13, 23, 0.85)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--space-3)',
            padding: 'var(--space-4)',
            zIndex: 50,
            textAlign: 'center'
          }}
        >
          <AlertTriangle size={28} style={{ color: '#f59e0b' }} />
          <div>
            <div style={{ fontWeight: '700', fontSize: 'var(--font-size-sm)', color: '#ffffff' }}>
              Basemap Tile Service Offline or Restricted
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px', maxWidth: '380px' }}>
              {errorMessage || 'Unable to fetch external cartographic tiles. Disaster observation register remains available.'}
            </div>
          </div>
          <button className="btn btn-sm" onClick={handleRetry} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <RefreshCw size={12} />
            <span>Retry Connection</span>
          </button>
        </div>
      )}

      {/* Geographic Extent & Synthetic Data Disclaimer HUD */}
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
          boxShadow: 'var(--shadow-xs)',
          zIndex: 10,
          pointerEvents: 'none'
        }}
      >
        <span style={{ fontWeight: '600', color: 'var(--color-text-primary)' }}>
          MapLibre GIS · {incidentId === 'florence_2018' ? 'Coastal North Carolina (34.5°N, 77.4°W)' : 'Tohoku Coastal Sector (38.4°N, 141.3°E)'}
        </span>
        <span style={{ fontSize: '10px', color: 'var(--color-text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>Basemap: {lastBaseLayerRef.current.toUpperCase()}</span>
          {mapMode === 'inundation' && (
            <span style={{ color: '#ef4444', fontWeight: '700' }}>
              ● {incidentId === 'florence_2018' ? 'STALENESS SECTORS ACTIVE' : 'SURGE ZONE ACTIVE (+1.4m)'}
            </span>
          )}
          <span>· Features: {features.length}</span>
        </span>
      </div>

      {/* Bottom Attribution & Demo Disclaimer */}
      <div
        style={{
          position: 'absolute',
          left: '12px',
          bottom: '8px',
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-xs)',
          padding: '3px 8px',
          fontSize: '10px',
          color: 'var(--color-text-muted)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          zIndex: 10
        }}
      >
        <Info size={11} style={{ color: 'var(--color-accent-primary)' }} />
        <span>
          <strong>GIS Model</strong> — Observations mapped to Tohoku coordinates. Synthetic demo data.
        </span>
      </div>

      {/* Cartographic Attribution Readout (Bottom Right) */}
      <div
        style={{
          position: 'absolute',
          right: '8px',
          bottom: '8px',
          backgroundColor: 'rgba(7, 13, 23, 0.75)',
          color: '#cbd5e1',
          padding: '2px 6px',
          borderRadius: '3px',
          fontSize: '9px',
          zIndex: 10,
          pointerEvents: 'auto'
        }}
        dangerouslySetInnerHTML={{
          __html:
            (mapMode === 'satellite' || (mapMode === 'inundation' && lastBaseLayerRef.current === 'satellite'))
              ? 'Tiles © Esri, Maxar, Earthstar'
              : (mapMode === 'terrain' || (mapMode === 'inundation' && lastBaseLayerRef.current === 'terrain'))
              ? '© OpenStreetMap, SRTM | OpenTopoMap'
              : 'Tiles © Esri, © OpenStreetMap contributors'
        }}
      />
    </div>
  );
};
