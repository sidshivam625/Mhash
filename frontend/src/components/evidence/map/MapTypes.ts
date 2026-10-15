export type MapLayerMode = 'terrain' | 'satellite' | 'inundation';
export type MapFeatureFilter = 'all' | 'shelters' | 'hazards' | 'roads';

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
  /** Real geographic longitude and latitude [lng, lat] for GIS engines */
  coordinates?: [number, number];
  /** Whether the coordinates are synthetic demo placements for simulation */
  isSyntheticLocation?: boolean;
}

export interface MapController {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  getZoom: () => number;
}

export interface MapRendererProps {
  features: MapFeature[];
  selectedFeatureId?: string | null;
  onSelectFeature?: (featureId: string) => void;
  mapMode: MapLayerMode;
  zoomLevel: number;
  height: string;
  onMapError?: (error: Error) => void;
  onControllerReady?: (controller: MapController | null) => void;
  onZoomChange?: (zoom: number) => void;
  incidentId?: string;
  center?: [number, number];
  initialZoom?: number;
  stalenessCells?: any[];
}

