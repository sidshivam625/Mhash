// Real-earth basemaps. Every tile comes from one host (Esri's public ArcGIS tile service), which is the host the
// content-security policy already allows (WEB_MAP_HOSTS), so nothing else needs to be opened up. Esri's attribution is
// shown on the map as its terms require. Tiles are fetched by the viewer's browser, so Esri sees which area is being viewed.
import type { StyleSpecification } from 'maplibre-gl';

const SERVICE = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const tiles = (service: string): string[] => [`${SERVICE}/${service}/MapServer/tile/{z}/{y}/{x}`];

export type BasemapId = 'satellite' | 'terrain' | 'streets' | 'dark';

export const BASEMAPS: { id: BasemapId; label: string; note: string }[] = [
  { id: 'satellite', label: 'Satellite', note: 'Aerial imagery' },
  { id: 'terrain', label: 'Terrain', note: 'Topographic map with relief' },
  { id: 'streets', label: 'Streets', note: 'Roads and place names' },
  { id: 'dark', label: 'Dark', note: 'Low-glare map for night use' }
];

const ATTRIBUTION = 'Tiles © Esri, Maxar, Earthstar Geographics, USGS, NOAA and the GIS User Community';

interface Options { labels: boolean; hillshade: boolean }

/** `labels` adds place names over imagery and the dark map; the terrain and street maps already carry their own. */
export function basemapStyle(id: BasemapId, { labels, hillshade }: Options): StyleSpecification {
  const sources: StyleSpecification['sources'] = {};
  const layers: StyleSpecification['layers'] = [{ id: 'paper', type: 'background', paint: { 'background-color': id === 'dark' ? '#0b0b0e' : '#e5e7eb' } }];
  const raster = (name: string, service: string, maxzoom: number, opacity = 1) => {
    sources[name] = { type: 'raster', tiles: tiles(service), tileSize: 256, maxzoom, attribution: ATTRIBUTION };
    layers.push({ id: name, type: 'raster', source: name, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 150 } });
  };

  if (id === 'satellite') raster('imagery', 'World_Imagery', 18);
  else if (id === 'terrain') raster('topo', 'World_Topo_Map', 18);
  else if (id === 'streets') raster('street', 'World_Street_Map', 18);
  else raster('dark', 'Canvas/World_Dark_Gray_Base', 16);

  if (hillshade && id !== 'satellite') raster('hillshade', 'Elevation/World_Hillshade', 16, id === 'dark' ? 0.35 : 0.5);
  if (labels && id === 'satellite') raster('labels', 'Reference/World_Boundaries_and_Places', 18);
  if (labels && id === 'dark') raster('labels', 'Canvas/World_Dark_Gray_Reference', 16);

  return { version: 8, sources, layers };
}
