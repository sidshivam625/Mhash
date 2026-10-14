import { SourceRegistryItem } from '../types/source';

export const MOCK_SOURCES: SourceRegistryItem[] = [
  {
    id: 'src-transport-01',
    name: 'Prefecture Transport Authority Archive',
    type: 'Official',
    collectorHealth: 'healthy',
    lastContactAt: '2026-10-14T10:44:00Z',
    latestObservationAt: '2026-10-14T10:00:00Z',
    observationAge: '44 min ago',
    isObservationOverdue: true,
    originGroup: 'Transport Data Hub (origin-inspection-104)',
    notes: 'Collector polling every 2 minutes succeeds, but upstream agency has not issued road updates since 10:00.'
  },
  {
    id: 'src-facility-02',
    name: 'Emergency Shelter Operations Channel',
    type: 'Field Report',
    collectorHealth: 'healthy',
    lastContactAt: '2026-10-14T10:42:00Z',
    latestObservationAt: '2026-10-14T10:24:00Z',
    observationAge: '20 min ago',
    isObservationOverdue: false,
    originGroup: 'Municipal Facility Registry (origin-count-018)',
    notes: 'Direct phone & web portal updates from shelter site directors.'
  },
  {
    id: 'src-warning-03',
    name: 'National Meteorological Hazard Feed',
    type: 'Bulletin Archive',
    collectorHealth: 'degraded',
    lastContactAt: '2026-10-14T10:35:00Z',
    latestObservationAt: '2026-10-14T10:18:00Z',
    observationAge: '26 min ago',
    isObservationOverdue: false,
    originGroup: 'Met Agency Broadcast CAP-AU',
    notes: 'Collector experiencing intermittent HTTP 429 rate limiting on secondary mirror.'
  },
  {
    id: 'src-sensor-gauge-04',
    name: 'Coastal Inundation Telemetry Network',
    type: 'Sensor',
    collectorHealth: 'healthy',
    lastContactAt: '2026-10-14T10:45:00Z',
    latestObservationAt: '2026-10-14T10:30:00Z',
    observationAge: '15 min ago',
    isObservationOverdue: false,
    originGroup: 'Telemetry Array ST-99',
    notes: 'Solar powered cellular hydrologic gauges.'
  },
  {
    id: 'src-mirror-05',
    name: 'Regional News Syndicate Mirror B',
    type: 'Media Aggregator',
    collectorHealth: 'healthy',
    lastContactAt: '2026-10-14T10:40:00Z',
    latestObservationAt: '2026-10-14T10:22:00Z',
    observationAge: '22 min ago',
    isObservationOverdue: false,
    originGroup: 'Republished feed (origin-inspection-104 copy)',
    upstreamDependency: 'Transport Authority Bulletin A-104',
    notes: 'Secondary reproduction of Transport Authority data. Do not count as independent confirmation.'
  }
];
