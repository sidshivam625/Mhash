import { Incident } from '../types/incident';

export const MOCK_INCIDENTS: Incident[] = [
  {
    id: 'inc-tohk-01',
    title: 'Tohoku Coastal Sector Inundation & Access Intelligence',
    hazardType: 'Tsunami & Infrastructure Disruption',
    region: 'Coastal Sector A & East District',
    lifecycle: 'historical_replay',
    startedAt: '2026-10-14T09:30:00Z',
    lastUpdatedAt: '2026-10-14T10:45:00Z',
    summary: 'Multi-agency response tracking road accessibility, shelter capacities, and warning version consistency across maritime and coastal transit corridors.',
    officialSourcesCount: 5,
    openTasksCount: 8,
    isFollowed: true
  },
  {
    id: 'inc-flod-02',
    title: 'Northern River Basin Overflow & Causeway Status',
    hazardType: 'Riverine Flash Flooding',
    region: 'North Basin District',
    lifecycle: 'active',
    startedAt: '2026-10-14T06:15:00Z',
    lastUpdatedAt: '2026-10-14T10:15:00Z',
    summary: 'Monitoring hydrologic gauge data, weir bypass rates, and emergency evacuation access along northern bypass arterial routes.',
    officialSourcesCount: 3,
    openTasksCount: 4,
    isFollowed: false
  },
  {
    id: 'florence_2018',
    title: 'Hurricane Florence (2018) Multi-Source Coastal Archive',
    hazardType: 'Hurricane, Storm Surge & Riverine Flood',
    region: 'Coastal North & South Carolina (Cape Fear / New Bern)',
    lifecycle: 'historical_replay',
    startedAt: '2018-09-12T18:00:00Z',
    lastUpdatedAt: '2018-09-14T12:00:00Z',
    summary: 'Public downloaded demonstration archive showing multi-source timelines (NOAA NHC, USGS, NCDOT, NCEM), decay curves, and staleness heatmaps under strict causal cutoff.',
    officialSourcesCount: 5,
    openTasksCount: 6,
    isFollowed: true
  }
];

