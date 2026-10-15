import { MapFeature } from './MapTypes';
import { SpatialStalenessCell, FlorenceRecord } from '../../../types/florence';
import { EvidenceRecord } from '../../../types/evidence';
import { MOCK_FLORENCE_RECORDS, MOCK_FLORENCE_STALENESS_CELLS } from '../../../mocks/florence.mock';
import { TOHOKU_INUNDATION_SURGE_POLYGON, TOHOKU_ROUTE_R12_CORRIDOR } from './basemapStyles';

export { MOCK_FLORENCE_STALENESS_CELLS };

export interface IncidentMapConfig {
  incidentId: string;
  hasGeographicData: boolean;
  center: [number, number];
  zoom: number;
  regionName: string;
  features: MapFeature[];
  stalenessCells?: SpatialStalenessCell[];
  inundationPolygon?: GeoJSON.Feature;
  corridorLine?: GeoJSON.Feature;
}

export const MOCK_TOHOKU_MAP_FEATURES: MapFeature[] = [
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

export function convertFlorenceToEvidenceRecord(rec: FlorenceRecord): EvidenceRecord {
  let entityName = rec.source.name;
  let featureName = 'Condition Report';
  let value = 'Active record';
  let status: 'supported' | 'ageing' | 'contested' | 'delayed' = 'supported';
  let statusLabel = 'Verified source';
  let severityLevel: 'green' | 'amber' | 'red' | 'blue' = 'blue';

  if (rec.record_type === 'storm_advisory') {
    entityName = `NHC Advisory #${rec.payload.advisory_number || ''} (${rec.payload.storm_name || 'Florence'})`;
    featureName = 'Storm Intensity & Track';
    value = `${rec.payload.storm_classification || 'Hurricane'}, Max Wind: ${rec.payload.max_sustained_wind_mph || '?'} mph`;
    severityLevel = 'red';
    status = (rec.payload.advisory_number || 0) >= 56 ? 'supported' : 'ageing';
    statusLabel = (rec.payload.advisory_number || 0) >= 56 ? 'Recent advisory' : 'Superseded advisory';
  } else if (rec.record_type === 'river_gauge') {
    entityName = rec.payload.station_name || 'USGS River Gauge';
    featureName = 'Water Stage & Trend';
    value = `Stage: ${rec.payload.water_level_stage_ft || '?'} ft (${rec.payload.flood_status || 'Rising'})`;
    severityLevel = 'amber';
    status = 'supported';
    statusLabel = 'Telemetry reporting';
  } else if (rec.record_type === 'road_closure') {
    entityName = `${rec.payload.route || 'Highway'} (${rec.payload.county || 'Coastal NC'})`;
    featureName = 'Corridor Accessibility';
    value = `${rec.payload.closure_status || 'Closed'}: ${rec.payload.reason || 'Water hazard'}`;
    severityLevel = 'amber';
    status = 'contested';
    statusLabel = 'Field confirmation required';
  } else if (rec.record_type === 'shelter_status') {
    entityName = rec.payload.shelter_name || 'Emergency Evacuation Shelter';
    featureName = 'Occupancy & Capacity';
    value = `Occupancy: ${rec.payload.current_occupancy || 0} / ${rec.payload.capacity || 0} (${rec.payload.status || 'Open'})`;
    severityLevel = 'green';
    status = 'supported';
    statusLabel = 'Direct facility count';
  } else {
    entityName = 'Crowdsourced Field Report';
    featureName = 'Community Observation';
    value = rec.payload.description || 'Flooding observed';
    severityLevel = 'amber';
    status = 'delayed';
    statusLabel = 'Unverified citizen report';
  }

  return {
    id: rec.id,
    incidentId: 'florence_2018',
    entityId: `ent-${rec.id}`,
    entityName,
    featureId: `feat-${rec.id}`,
    featureName,
    sourceId: rec.source.id,
    sourceName: rec.source.name,
    originId: `origin-${rec.id}`,
    value,
    observedAt: rec.observed_at || rec.published_at || '2018-09-13T09:00:00Z',
    publishedAt: rec.published_at || '2018-09-13T09:00:00Z',
    availableAt: rec.available_at || rec.published_at || '2018-09-13T09:05:00Z',
    status,
    statusLabel,
    severityLevel,
    reason: `Hurricane Florence archive record downloaded from ${rec.source.name}. SHA-256: ${rec.provenance?.sha256 ? rec.provenance.sha256.slice(0, 12) + '...' : 'verified'}`,
    flags: ['downloaded_archive', 'objective_4_real_fixture'],
    locationScope: rec.payload.county ? `${rec.payload.county}, NC` : 'Coastal North Carolina',
    freshnessIndex: rec.freshness?.score ?? 0.85,
    conflictScore: rec.conflicts_with?.length ? 0.75 : 0.05,
    originalUrl: rec.source.url
  };
}

export function convertFlorenceToMapFeature(rec: FlorenceRecord): MapFeature {
  const ev = convertFlorenceToEvidenceRecord(rec);
  let type: 'shelter' | 'hazard' | 'road' | 'telemetry' | 'unit' = 'hazard';
  if (rec.record_type === 'shelter_status') type = 'shelter';
  else if (rec.record_type === 'road_closure') type = 'road';
  else if (rec.record_type === 'river_gauge') type = 'telemetry';
  else if (rec.record_type === 'storm_advisory') type = 'hazard';

  const coords = (rec.geometry && rec.geometry.type === 'Point' && Array.isArray(rec.geometry.coordinates))
    ? (rec.geometry.coordinates as [number, number])
    : undefined;

  return {
    id: rec.id,
    name: ev.entityName,
    property: ev.featureName,
    value: ev.value,
    status: (ev.status === 'supported' || ev.status === 'ageing' || ev.status === 'contested' || ev.status === 'delayed')
      ? ev.status
      : 'supported',
    severityLevel: (ev.severityLevel === 'green' || ev.severityLevel === 'amber' || ev.severityLevel === 'red' || ev.severityLevel === 'blue')
      ? ev.severityLevel
      : 'blue',
    x: coords ? `${coords[0]}` : '50%',
    y: coords ? `${coords[1]}` : '50%',
    type,
    details: ev.reason,
    coordinates: coords,
    isSyntheticLocation: false
  };
}

export function getFlorenceMapFeatures(): MapFeature[] {
  return MOCK_FLORENCE_RECORDS
    .filter((r) => r.geometry && r.geometry.type === 'Point' && Array.isArray(r.geometry.coordinates))
    .map(convertFlorenceToMapFeature);
}

export function getFlorenceEvidenceRecords(): EvidenceRecord[] {
  return MOCK_FLORENCE_RECORDS.map(convertFlorenceToEvidenceRecord);
}

export function createFlorenceStalenessGeoJson(
  cells: SpatialStalenessCell[],
  selectedZoneId?: string | null
): GeoJSON.FeatureCollection {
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
}

export function getIncidentMapConfig(incidentId?: string | null): IncidentMapConfig {
  if (incidentId === 'florence_2018') {
    return {
      incidentId: 'florence_2018',
      hasGeographicData: true,
      center: [-77.4, 34.45],
      zoom: 7.6,
      regionName: 'Coastal North Carolina · Cape Fear / New Bern',
      features: getFlorenceMapFeatures(),
      stalenessCells: MOCK_FLORENCE_STALENESS_CELLS
    };
  }

  if (!incidentId || incidentId === 'inc-tohk-01') {
    return {
      incidentId: 'inc-tohk-01',
      hasGeographicData: true,
      center: [141.295, 38.425],
      zoom: 11.5,
      regionName: 'Tōhoku Coast, Japan · Miyagi / Ishinomaki Bay',
      features: MOCK_TOHOKU_MAP_FEATURES,
      inundationPolygon: TOHOKU_INUNDATION_SURGE_POLYGON,
      corridorLine: TOHOKU_ROUTE_R12_CORRIDOR
    };
  }

  // Incidents without registered geographic data (e.g., inc-flod-02)
  return {
    incidentId,
    hasGeographicData: false,
    center: [0, 0],
    zoom: 1,
    regionName: 'Unknown District',
    features: []
  };
}
