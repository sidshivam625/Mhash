import type { StyleSpecification } from 'maplibre-gl';
import { MapLayerMode } from './MapTypes';

/**
 * BASEMAP TILE PROVIDERS & ATTRIBUTION DOCUMENTATION:
 *
 * 1. ESRI World Imagery:
 *    - Provider: Environmental Systems Research Institute (Esri)
 *    - Tiles: ArcGIS World Imagery REST tile service
 *    - Attribution: "Tiles © Esri — Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community"
 *    - Usage: High-resolution satellite imagery for disaster damage & coastline assessment.
 *
 * 2. OpenTopoMap:
 *    - Provider: OpenTopoMap / OpenStreetMap contributors
 *    - Tiles: opentopomap.org raster tiles
 *    - Attribution: "© OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)"
 *    - Usage: Public elevation and topographic contour rendering.
 *
 * 3. ESRI Canvas World Dark Gray & Light Gray Base:
 *    - Provider: Environmental Systems Research Institute (Esri)
 *    - Tiles: ArcGIS Canvas World Dark Gray & Light Gray REST services
 *    - Attribution: "Tiles © Esri — Sources: Esri, DeLorme, NAVTEQ"
 *    - Usage: Tactical, high-contrast operational basemaps designed for hazard and telemetry overlays. No token required.
 */

export const BASEMAP_ATTRIBUTIONS = {
  esriDark: 'Tiles © <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, DeLorme, NAVTEQ',
  esriLight: 'Tiles © <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, DeLorme, NAVTEQ',
  satellite: 'Tiles © <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, Maxar, Earthstar Geographics, USDA, USGS',
  terrain: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, SRTM | Map style: © <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a>'
};

export function getBasemapStyle(
  mode: MapLayerMode,
  resolvedTheme: 'dark' | 'light',
  baseLayer: 'terrain' | 'satellite' = 'terrain'
): StyleSpecification {
  // If satellite mode or surge zone overlay requested over satellite
  if (mode === 'satellite' || (mode === 'inundation' && baseLayer === 'satellite')) {
    return {
      version: 8,
      sources: {
        'esri-imagery': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
          ],
          tileSize: 256,
          attribution: BASEMAP_ATTRIBUTIONS.satellite
        }
      },
      layers: [
        {
          id: 'satellite-tiles',
          type: 'raster',
          source: 'esri-imagery',
          minzoom: 0,
          maxzoom: 19
        }
      ]
    };
  }

  // If terrain mode or surge zone overlay requested over terrain
  if (mode === 'terrain' || (mode === 'inundation' && baseLayer === 'terrain')) {
    return {
      version: 8,
      sources: {
        'opentopo-terrain': {
          type: 'raster',
          tiles: [
            'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
            'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
            'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'
          ],
          tileSize: 256,
          attribution: BASEMAP_ATTRIBUTIONS.terrain
        }
      },
      layers: [
        {
          id: 'terrain-tiles',
          type: 'raster',
          source: 'opentopo-terrain',
          minzoom: 0,
          maxzoom: 17
        }
      ]
    };
  }

  // Tactical / Operational base styles (Clean Esri Canvas with zero API key requirement)
  const isDark = resolvedTheme === 'dark';
  const esriCanvasService = isDark ? 'World_Dark_Gray_Base' : 'World_Light_Gray_Base';
  const attribution = isDark ? BASEMAP_ATTRIBUTIONS.esriDark : BASEMAP_ATTRIBUTIONS.esriLight;

  return {
    version: 8,
    sources: {
      'esri-canvas-basemap': {
        type: 'raster',
        tiles: [
          `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${esriCanvasService}/MapServer/tile/{z}/{y}/{x}`
        ],
        tileSize: 256,
        attribution
      }
    },
    layers: [
      {
        id: 'esri-canvas-layer',
        type: 'raster',
        source: 'esri-canvas-basemap',
        minzoom: 0,
        maxzoom: 19
      }
    ]
  };
}

/**
 * GeoJSON Features for Tohoku Coastal Disaster Scenario (Ishinomaki / Matsushima Bay)
 * Labeled explicitly as synthetic demonstration data for disaster intelligence testing.
 */
export const TOHOKU_INUNDATION_SURGE_POLYGON = {
  type: 'Feature' as const,
  properties: {
    name: 'Coastal Water Surge Inundation Extent',
    hazardLevel: 'Critical',
    observedSurgeHeight: '+1.4m'
  },
  geometry: {
    type: 'Polygon' as const,
    coordinates: [
      [
        [141.275, 38.412],
        [141.335, 38.405],
        [141.350, 38.435],
        [141.315, 38.455],
        [141.282, 38.438],
        [141.275, 38.412]
      ]
    ]
  }
};

export const TOHOKU_ROUTE_R12_CORRIDOR = {
  type: 'Feature' as const,
  properties: {
    name: 'Route R-12 Arterial Highway Corridor',
    status: 'Pre-surge open report (needs reverification)'
  },
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [141.238, 38.455],
      [141.265, 38.435],
      [141.285, 38.420],
      [141.305, 38.415],
      [141.340, 38.395]
    ]
  }
};
