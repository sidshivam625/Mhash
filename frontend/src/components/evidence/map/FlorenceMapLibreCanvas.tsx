import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { SpatialStalenessCell, FlorenceRecord } from '../../../types/florence';
import { getBasemapStyle } from './basemapStyles';
import { useTheme } from '../../../app/context/ThemeContext';
import { ZoomIn, ZoomOut, RotateCcw, AlertTriangle } from 'lucide-react';


interface FlorenceMapLibreCanvasProps {
  cells: SpatialStalenessCell[];
  records: FlorenceRecord[];
  selectedZoneId?: string | null;
  selectedRecordId?: string | null;
  onSelectZone?: (zoneId: string) => void;
  onSelectRecord?: (record: FlorenceRecord) => void;
  height?: string;
}

export const FlorenceMapLibreCanvas: React.FC<FlorenceMapLibreCanvasProps> = ({
  cells,
  records,
  selectedZoneId,
  selectedRecordId,
  onSelectZone,
  onSelectRecord,
  height = '420px'
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const { resolvedTheme } = useTheme();

  const [mapLoaded, setMapLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeBaseLayer, setActiveBaseLayer] = useState<'terrain' | 'satellite' | 'dark'>('terrain');

  // North Carolina Coastal Sector Center: Cape Fear / New Bern / Wilmington corridor
  const ncCenter: [number, number] = [-77.4, 34.45];
  const ncZoom = 7.6;

  // Convert cells into GeoJSON FeatureCollection
  const getGeoJsonData = useCallback((): GeoJSON.FeatureCollection => {
    return {
      type: 'FeatureCollection',
      features: cells.map((cell) => {
        let fillColor = '#94a3b8';
        let borderColor = '#64748b';

        switch (cell.staleness_category) {
          case 'fresh':
            fillColor = '#10b981';
            borderColor = '#059669';
            break;
          case 'aging':
            fillColor = '#f59e0b';
            borderColor = '#d97706';
            break;
          case 'stale':
            fillColor = '#ef4444';
            borderColor = '#dc2626';
            break;
          case 'no_data':
          default:
            fillColor = '#94a3b8';
            borderColor = '#64748b';
            break;
        }

        const isSelected = selectedZoneId === cell.zone_id;

        return {
          type: 'Feature',
          id: cell.zone_id,
          properties: {
            zone_id: cell.zone_id,
            zone_name: cell.zone_name,
            county: cell.county,
            staleness_category: cell.staleness_category,
            record_count: cell.record_count,
            dominant_source: cell.dominant_source_name || 'None',
            newest_observed: cell.newest_observed_at || 'None',
            fillColor,
            borderColor,
            borderWidth: isSelected ? 3.5 : 2.0,
            fillOpacity: isSelected ? 0.55 : 0.32
          },
          geometry: cell.geometry
        };
      })
    };
  }, [cells, selectedZoneId]);

  // Update or add GeoJSON layers
  const updateStalenessLayers = useCallback(
    (map: maplibregl.Map) => {
      try {
        if (!map.isStyleLoaded()) return;
        const geojsonData = getGeoJsonData();

        const existingSource = map.getSource('florence-staleness-source') as maplibregl.GeoJSONSource | undefined;
        if (existingSource) {
          existingSource.setData(geojsonData);
        } else {
          map.addSource('florence-staleness-source', {
            type: 'geojson',
            data: geojsonData
          });
        }

        if (!map.getLayer('florence-staleness-fills')) {
          map.addLayer({
            id: 'florence-staleness-fills',
            type: 'fill',
            source: 'florence-staleness-source',
            paint: {
              'fill-color': ['get', 'fillColor'],
              'fill-opacity': ['get', 'fillOpacity']
            }
          });

          // Click on polygon selects zone
          map.on('click', 'florence-staleness-fills', (e) => {
            if (e.features && e.features.length > 0) {
              const zoneId = e.features[0].properties?.zone_id;
              if (zoneId && onSelectZone) {
                onSelectZone(zoneId);
              }
            }
          });

          // Change cursor on hover
          map.on('mouseenter', 'florence-staleness-fills', () => {
            map.getCanvas().style.cursor = 'pointer';
          });
          map.on('mouseleave', 'florence-staleness-fills', () => {
            map.getCanvas().style.cursor = '';
          });
        } else {
          map.setPaintProperty('florence-staleness-fills', 'fill-color', ['get', 'fillColor']);
          map.setPaintProperty('florence-staleness-fills', 'fill-opacity', ['get', 'fillOpacity']);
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
        } else {
          map.setPaintProperty('florence-staleness-lines', 'line-color', ['get', 'borderColor']);
          map.setPaintProperty('florence-staleness-lines', 'line-width', ['get', 'borderWidth']);
        }
      } catch (err) {
        console.warn('Error updating staleness map layers:', err);
      }
    },
    [getGeoJsonData, onSelectZone]
  );

  // Update Point Markers for records with coordinates
  const renderRecordMarkers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // Filter records that have point geometry
    const pointRecords = records.filter(
      (r) => r.geometry && r.geometry.type === 'Point' && Array.isArray(r.geometry.coordinates)
    );

    pointRecords.forEach((rec) => {
      const coords = rec.geometry!.coordinates as [number, number];
      const isSelected = selectedRecordId === rec.id;

      // Color based on source type
      let markerBg = '#0284c7';
      let iconText = '●';
      if (rec.record_type === 'storm_advisory') {
        markerBg = '#dc2626';
        iconText = '🌀';
      } else if (rec.record_type === 'river_gauge') {
        markerBg = '#0891b2';
        iconText = '≋';
      } else if (rec.record_type === 'road_closure') {
        markerBg = '#d97706';
        iconText = '⚠';
      } else if (rec.record_type === 'shelter_status') {
        markerBg = '#7c3aed';
        iconText = '⌂';
      }

      const el = document.createElement('div');
      el.className = 'florence-gis-marker';
      el.style.cursor = 'pointer';
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.alignItems = 'center';

      const dot = document.createElement('div');
      dot.style.width = isSelected ? '26px' : '20px';
      dot.style.height = isSelected ? '26px' : '20px';
      dot.style.borderRadius = '50%';
      dot.style.backgroundColor = markerBg;
      dot.style.border = isSelected ? '3px solid white' : '2px solid white';
      dot.style.boxShadow = isSelected ? '0 0 10px rgba(0,0,0,0.45)' : '0 1px 4px rgba(0,0,0,0.3)';
      dot.style.display = 'flex';
      dot.style.alignItems = 'center';
      dot.style.justifyContent = 'center';
      dot.style.fontSize = isSelected ? '13px' : '10px';
      dot.style.color = 'white';
      dot.style.fontWeight = 'bold';
      dot.textContent = iconText;

      el.appendChild(dot);

      // Tooltip popup
      const popup = new maplibregl.Popup({ offset: 12, closeButton: false }).setHTML(
        `<div style="font-family: sans-serif; font-size: 11px; padding: 2px;">
          <strong>${rec.source.name}</strong><br/>
          <span style="color: #64748b;">${rec.id}</span>
        </div>`
      );

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .setPopup(popup)
        .addTo(map);

      el.addEventListener('click', (evt) => {
        evt.stopPropagation();
        onSelectRecord?.(rec);
      });

      markersRef.current.push(marker);
    });
  }, [records, selectedRecordId, onSelectRecord]);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    let mapMode: 'terrain' | 'satellite' = 'terrain';
    if (activeBaseLayer === 'satellite') mapMode = 'satellite';

    const style = getBasemapStyle(mapMode, resolvedTheme);

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style,
      center: ncCenter,
      zoom: ncZoom,
      attributionControl: false
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const resizeObserver = new ResizeObserver(() => {
      if (mapRef.current) {
        mapRef.current.resize();
      }
    });
    resizeObserver.observe(mapContainerRef.current);

    map.on('load', () => {
      setMapLoaded(true);
      setHasError(false);
      map.resize();
      map.jumpTo({ center: ncCenter, zoom: ncZoom });
      updateStalenessLayers(map);
      renderRecordMarkers();
    });

    map.on('error', (e) => {
      console.warn('MapLibre error:', e);
      if (!mapLoaded) {
        setHasError(true);
        setErrorMessage('Map tiles temporarily unreachable. Falling back to local sector grid.');
      }
    });

    mapRef.current = map;

    return () => {
      resizeObserver.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [activeBaseLayer, resolvedTheme]);

  // Update layers and markers when data or selection changes
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    if (mapRef.current.isStyleLoaded()) {
      updateStalenessLayers(mapRef.current);
    }
    renderRecordMarkers();
  }, [cells, records, mapLoaded, updateStalenessLayers, renderRecordMarkers]);

  const handleZoomIn = () => {
    mapRef.current?.zoomIn({ duration: 200 });
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut({ duration: 200 });
  };

  const handleReset = () => {
    mapRef.current?.flyTo({ center: ncCenter, zoom: ncZoom, duration: 400 });
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height,
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        border: '1px solid var(--color-border)'
      }}
    >
      {/* Map Canvas */}
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />

      {/* Floating Basemap & GIS Controls */}
      <div
        style={{
          position: 'absolute',
          top: '12px',
          right: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          zIndex: 10
        }}
      >
        {/* Basemap Mode Selector */}
        <div
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.94)',
            backdropFilter: 'blur(4px)',
            borderRadius: 'var(--radius-sm)',
            padding: '2px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            display: 'flex',
            border: '1px solid var(--color-border)'
          }}
        >
          <button
            className={`btn btn-sm ${activeBaseLayer === 'terrain' ? 'btn-primary' : ''}`}
            onClick={() => setActiveBaseLayer('terrain')}
            style={{ fontSize: '10px', padding: '2px 8px' }}
          >
            Terrain
          </button>
          <button
            className={`btn btn-sm ${activeBaseLayer === 'satellite' ? 'btn-primary' : ''}`}
            onClick={() => setActiveBaseLayer('satellite')}
            style={{ fontSize: '10px', padding: '2px 8px' }}
          >
            Satellite
          </button>
        </div>

        {/* Zoom Controls */}
        <div
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.94)',
            backdropFilter: 'blur(4px)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            border: '1px solid var(--color-border)'
          }}
        >
          <button
            className="btn btn-sm"
            onClick={handleZoomIn}
            style={{ padding: '6px', border: 'none', background: 'transparent' }}
            aria-label="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <button
            className="btn btn-sm"
            onClick={handleZoomOut}
            style={{ padding: '6px', border: 'none', background: 'transparent', borderTop: '1px solid var(--color-border-subtle)' }}
            aria-label="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            className="btn btn-sm"
            onClick={handleReset}
            style={{ padding: '6px', border: 'none', background: 'transparent', borderTop: '1px solid var(--color-border-subtle)' }}
            aria-label="Reset North Carolina view"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Floating Map Legend & Verification Tag */}
      <div
        style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          backgroundColor: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(4px)',
          borderRadius: 'var(--radius-sm)',
          padding: '6px 10px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
          border: '1px solid var(--color-border)',
          fontSize: '11px',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}
      >
        <div style={{ fontWeight: 'bold', color: 'var(--color-navy-900)', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <span>Coastal NC Staleness Layer</span>
          <span style={{ fontSize: '9px', padding: '1px 4px', backgroundColor: '#fff4dc', color: '#8c5306', borderRadius: 'var(--radius-xs)' }}>
            MapLibre GeoJSON
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '10px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <span style={{ width: '8px', height: '8px', backgroundColor: '#10b981', borderRadius: '2px' }}></span>
            Fresh (&lt;3h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <span style={{ width: '8px', height: '8px', backgroundColor: '#f59e0b', borderRadius: '2px' }}></span>
            Aging (3–6h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <span style={{ width: '8px', height: '8px', backgroundColor: '#ef4444', borderRadius: '2px' }}></span>
            Stale (&gt;6h)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
            <span style={{ width: '8px', height: '8px', backgroundColor: '#94a3b8', borderRadius: '2px' }}></span>
            No Data
          </span>
        </div>
      </div>

      {/* Fallback notice if tiles fail */}
      {hasError && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            backgroundColor: 'rgba(255, 255, 255, 0.95)',
            padding: 'var(--space-4)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
            textAlign: 'center',
            maxWidth: '320px'
          }}
        >
          <AlertTriangle size={24} style={{ color: '#d97706', margin: '0 auto var(--space-2)' }} />
          <div style={{ fontSize: 'var(--font-size-xs)', fontWeight: 'bold' }}>Offline Map Notification</div>
          <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
            {errorMessage}
          </div>
        </div>
      )}
    </div>
  );
};
