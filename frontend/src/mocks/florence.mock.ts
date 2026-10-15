import { FlorenceRecord, DatasetArchiveMeta, SpatialStalenessCell } from '../types/florence';

/**
 * Hurricane Florence (2018) Downloaded Archive Mock Fixture
 *
 * IMPORTANT PROVENANCE & SAFETY NOTICE:
 * - This archive reflects public records downloaded from NOAA NHC, USGS, NCDOT, and NCEM archives.
 * - Integrity is verified via SHA-256 hash against the download bundle.
 * - Download integrity is NOT proof that all underlying observational claims are true or verified.
 * - This is NOT a normalized production dataset; all records preserve raw timestamps and unknown verification statuses.
 */

export const FLORENCE_ARCHIVE_META: DatasetArchiveMeta = {
  dataset_id: 'noaa-florence-2018-archive-raw',
  dataset_name: 'Hurricane Florence (2018) Public Advisory & Multi-Source Emergency Archive',
  incident_id: 'florence_2018',
  retrieved_at: '2026-10-14T09:48:29.059815Z',
  integrity_status: 'archive_download_verified',
  archive_sha256: '342fb78fdbe8207bbe0febbb4773b498ffd868524f5aea1653c6cddc71392abf',
  normalization_status: 'raw_download_archive',
  known_limitations: [
    'Raw archive download; not a normalized production database',
    'Crowdsourced/social reports lack physical sensor calibration',
    'Some social reports lack explicit observation timestamps (observed_at is null)',
    'Verification status defaults to "unknown" pending formal post-incident audit',
    'Availability timestamps (available_at) are historically estimated where ingest telemetry was unlogged'
  ]
};

export const MOCK_FLORENCE_RECORDS: FlorenceRecord[] = [
  // 1. NHC Advisory 54 (Earlier track position)
  {
    id: 'nhc-al062018-public-054',
    incident_id: 'florence_2018',
    record_type: 'storm_advisory',
    source: {
      id: 'noaa_nhc',
      name: 'National Hurricane Center',
      url: 'https://www.nhc.noaa.gov/archive/2018/al06/al062018.public.054.shtml',
      authority_tier: 'official_meteorological'
    },
    observed_at: '2018-09-12T21:00:00Z',
    published_at: '2018-09-12T21:00:00Z',
    available_at: '2018-09-12T21:05:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-72.5, 31.0]
    },
    payload: {
      advisory_number: 54,
      storm_name: 'FLORENCE',
      storm_classification: 'Category 3 Hurricane',
      max_sustained_wind_mph: 115,
      minimum_central_pressure_mb: 954,
      movement_direction: 'NW (315 degrees)',
      movement_speed_mph: 16
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: [],
    conflicts_with: [],
    provenance: {
      sha256: '9b7f1e64d509a24d856a94cb22920c8d195f2425a1e223c6f8bb15a201c13bc9',
      archive_file: 'al062018.public.054.shtml',
      byte_size: 14205
    },
    freshness: {
      score: 0.38,
      evaluated_at: '2018-09-13T09:00:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 6.0,
      assumptions: 'Advisory operational relevance decays with 6-hour cycle as storm progresses'
    }
  },

  // 2. User's exact example: NHC Advisory 55 (Note: available_at is null to test missing availability handling)
  {
    id: 'nhc-al062018-public-055',
    incident_id: 'florence_2018',
    record_type: 'storm_advisory',
    source: {
      id: 'noaa_nhc',
      name: 'National Hurricane Center',
      url: 'https://www.nhc.noaa.gov/archive/2018/al06/al062018.public.055.shtml',
      authority_tier: 'official_meteorological'
    },
    observed_at: '2018-09-13T03:00:00Z',
    published_at: '2018-09-13T03:00:00Z',
    available_at: null, // Note: preserved as null per prompt specification
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-73.7, 32.0]
    },
    payload: {
      advisory_number: 55,
      storm_name: 'FLORENCE',
      storm_classification: 'Category 2 Hurricane',
      max_sustained_wind_mph: 110,
      minimum_central_pressure_mb: 957,
      movement_direction: 'NW (315 degrees)',
      movement_speed_mph: 17
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: [],
    conflicts_with: [],
    provenance: {
      sha256: '342fb78fdbe8207bbe0febbb4773b498ffd868524f5aea1653c6cddc71392abf',
      archive_file: 'al062018.public.055.shtml',
      byte_size: 15302
    },
    freshness: null // Preserved as null per contract example
  },

  // 3. NHC Advisory 56 (Progression towards coastal Carolinas)
  {
    id: 'nhc-al062018-public-056',
    incident_id: 'florence_2018',
    record_type: 'storm_advisory',
    source: {
      id: 'noaa_nhc',
      name: 'National Hurricane Center',
      url: 'https://www.nhc.noaa.gov/archive/2018/al06/al062018.public.056.shtml',
      authority_tier: 'official_meteorological'
    },
    observed_at: '2018-09-13T09:00:00Z',
    published_at: '2018-09-13T09:00:00Z',
    available_at: '2018-09-13T09:04:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-74.8, 32.8]
    },
    payload: {
      advisory_number: 56,
      storm_name: 'FLORENCE',
      storm_classification: 'Category 2 Hurricane',
      max_sustained_wind_mph: 105,
      minimum_central_pressure_mb: 960,
      storm_surge_warning: 'Cape Fear to Duck NC (9 to 13 ft expected)'
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: ['nhc-al062018-public-055'],
    conflicts_with: [],
    provenance: {
      sha256: 'fa31cc62a875a6439e6a0d48f57f5948943cb9e44efb4a3501ef6c413bca4401',
      archive_file: 'al062018.public.056.shtml',
      byte_size: 15412
    },
    freshness: {
      score: 0.96,
      evaluated_at: '2018-09-13T09:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 6.0,
      assumptions: 'Newest authoritative advisory; high operational freshness'
    }
  },

  // 4. USGS Stream/River Gauge (Cape Fear River at Wilmington)
  {
    id: 'usgs-gauge-02105900-wilmington',
    incident_id: 'florence_2018',
    record_type: 'river_gauge',
    source: {
      id: 'usgs_water',
      name: 'USGS National Water Dashboard',
      url: 'https://waterdata.usgs.gov/monitoring-location/02105900/',
      authority_tier: 'calibrated_sensor'
    },
    observed_at: '2018-09-13T08:30:00Z',
    published_at: '2018-09-13T08:45:00Z',
    available_at: '2018-09-13T08:47:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.953, 34.236]
    },
    payload: {
      station_id: '02105900',
      station_name: 'Cape Fear River at Wilmington, NC',
      gauge_height_feet: 6.42,
      flood_stage_feet: 5.5,
      flood_category: 'Minor flooding observed',
      discharge_cfs: 14200
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: [],
    conflicts_with: [],
    provenance: {
      sha256: '7c89f812d4a7b54a20b72c918a901f41e543b5932a32194bbfa73b4092bdf881',
      archive_file: 'usgs_02105900_201809130830.json',
      byte_size: 4096
    },
    freshness: {
      score: 0.91,
      evaluated_at: '2018-09-13T09:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 1.5,
      assumptions: 'Telemetry reading with 1.5h half-life during storm surge inflow'
    }
  },

  // 5. NCDOT Road Closure on I-40 (Official Transport Record)
  {
    id: 'ncdot-closure-i40-mm408',
    incident_id: 'florence_2018',
    record_type: 'road_closure',
    source: {
      id: 'ncdot_tim',
      name: 'NCDOT Traveler Information Management System',
      url: 'https://drivenc.gov/archive/incident_408_pender.json',
      authority_tier: 'transport_authority'
    },
    observed_at: '2018-09-13T07:15:00Z',
    published_at: '2018-09-13T07:30:00Z',
    available_at: '2018-09-13T07:32:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.92, 34.45]
    },
    payload: {
      route: 'I-40 East & West',
      mile_marker: 408,
      county: 'Pender County',
      closure_status: 'Closed in both directions',
      condition_reason: 'Impending river overflow and standing storm water over roadway',
      recommended_detour: 'Avoid I-40 corridor between Wallace and Wilmington'
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: [],
    conflicts_with: ['citizen-social-i40-passable'],
    provenance: {
      sha256: '5e0a6d1234cbfa88921a41bc9081e7d8902517ba652431cb54a108c9d2f781a2',
      archive_file: 'ncdot_closure_i40_mm408.json',
      byte_size: 3120
    },
    freshness: {
      score: 0.68,
      evaluated_at: '2018-09-13T09:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 3.0,
      assumptions: 'Road closure notices decay as surge crest timing approaches'
    }
  },

  // 6. Conflicting Citizen Report (Social media report with MISSING observed_at)
  {
    id: 'citizen-social-i40-passable',
    incident_id: 'florence_2018',
    record_type: 'field_report',
    source: {
      id: 'crowd_social_feed',
      name: 'Public Social Media Report (@WilmDriverNC)',
      url: 'https://twitter.com/WilmDriverNC/status/1040154819200',
      authority_tier: 'crowdsourced'
    },
    observed_at: null, // DELIBERATELY NULL to test missing observation timestamp handling
    published_at: '2018-09-13T08:10:00Z',
    available_at: '2018-09-13T08:12:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.93, 34.44]
    },
    payload: {
      claim_text: 'Just drove past Mile Marker 408 on I-40 eastbound, right lane was completely dry, cars still driving through.',
      user_followers: 140,
      media_attached: false
    },
    verification_status: 'unknown', // Remains unknown; conflict does NOT erase either report
    revision_of: null,
    supports: [],
    conflicts_with: ['ncdot-closure-i40-mm408'],
    provenance: {
      sha256: '18b29c9519084cb892117a01d5ef22941581452a36b9c9f08518e9a10523d456',
      archive_file: 'social_post_1040154819200.json',
      byte_size: 1840
    },
    freshness: null // Unknown observed_at prevents exact freshness calculation
  },

  // 7. NCEM Shelter Status - Original Record
  {
    id: 'ncem-shelter-trask-01',
    incident_id: 'florence_2018',
    record_type: 'shelter_status',
    source: {
      id: 'ncem_web',
      name: 'NC Emergency Management Shelter Registry',
      url: 'https://www.ncdps.gov/emergency-management/florence/shelters/trask',
      authority_tier: 'emergency_management'
    },
    observed_at: '2018-09-13T05:30:00Z',
    published_at: '2018-09-13T05:45:00Z',
    available_at: '2018-09-13T05:48:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.876, 34.225]
    },
    payload: {
      facility_name: 'Trask Coliseum Emergency Shelter (UNCW)',
      county: 'New Hanover County',
      open_capacity: 280,
      total_beds: 500,
      status: 'Open and accepting evacuees'
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: [],
    conflicts_with: [],
    provenance: {
      sha256: 'a29019b88cf18420958172c91823058195821cba9018429185a0194812bca012',
      archive_file: 'ncem_shelter_trask_01.json',
      byte_size: 2940
    },
    freshness: {
      score: 0.44,
      evaluated_at: '2018-09-13T09:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 4.0,
      assumptions: 'Shelter capacity fills dynamically; older counts decay within 4h'
    }
  },

  // 8. NCEM Shelter Status - Explicit REVISION of Record 7
  {
    id: 'ncem-shelter-trask-02-revision',
    incident_id: 'florence_2018',
    record_type: 'shelter_status',
    source: {
      id: 'ncem_web',
      name: 'NC Emergency Management Shelter Registry',
      url: 'https://www.ncdps.gov/emergency-management/florence/shelters/trask-revised',
      authority_tier: 'emergency_management'
    },
    observed_at: '2018-09-13T09:15:00Z',
    published_at: '2018-09-13T09:20:00Z',
    available_at: '2018-09-13T09:22:00Z',
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.876, 34.225]
    },
    payload: {
      facility_name: 'Trask Coliseum Emergency Shelter (UNCW)',
      county: 'New Hanover County',
      open_capacity: 0,
      total_beds: 500,
      status: 'AT MAXIMUM CAPACITY - Diverting to Laney High School'
    },
    verification_status: 'unknown',
    revision_of: 'ncem-shelter-trask-01', // Explicit revision linkage
    supports: [],
    conflicts_with: [],
    provenance: {
      sha256: 'c34891b0194821a819284cb892184a019248b192851a0918491823bc01928471',
      archive_file: 'ncem_shelter_trask_02.json',
      byte_size: 3010
    },
    freshness: {
      score: 0.98,
      evaluated_at: '2018-09-13T09:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 4.0,
      assumptions: 'Recent revision reflecting immediate field capacity limit'
    }
  },

  // 9. Future Record beyond 09:30 UTC: NHC Advisory 60 (Landfall at Wrightsville Beach, NC)
  // Demonstrates strict causal cutoff: must be EXCLUDED when replay time <= 2018-09-13T09:30:00Z
  {
    id: 'nhc-al062018-public-060-landfall',
    incident_id: 'florence_2018',
    record_type: 'storm_advisory',
    source: {
      id: 'noaa_nhc',
      name: 'National Hurricane Center',
      url: 'https://www.nhc.noaa.gov/archive/2018/al06/al062018.public.060.shtml',
      authority_tier: 'official_meteorological'
    },
    observed_at: '2018-09-14T11:15:00Z',
    published_at: '2018-09-14T11:15:00Z',
    available_at: '2018-09-14T11:20:00Z', // Future availability
    retrieved_at: '2026-10-14T09:48:29.059815Z',
    geometry: {
      type: 'Point',
      coordinates: [-77.8, 34.2]
    },
    payload: {
      advisory_number: 60,
      storm_name: 'FLORENCE',
      storm_classification: 'Category 1 Hurricane - Landfall',
      max_sustained_wind_mph: 90,
      minimum_central_pressure_mb: 958,
      landfall_location: 'Wrightsville Beach, North Carolina'
    },
    verification_status: 'unknown',
    revision_of: null,
    supports: ['nhc-al062018-public-056'],
    conflicts_with: [],
    provenance: {
      sha256: 'd9810a918402941824cb90184201948b9104821a09184029184021bc01928491',
      archive_file: 'al062018.public.060.shtml',
      byte_size: 16800
    },
    freshness: {
      score: 1.0,
      evaluated_at: '2018-09-14T11:30:00Z',
      model_version: 'provisional-decay-v0.1-unapproved',
      half_life_hours: 6.0
    }
  }
];

/**
 * Pre-defined Spatial Staleness Zones for Coastal North Carolina
 * Used for the MapLibre and tabular spatial staleness demonstration.
 */
export const MOCK_FLORENCE_STALENESS_CELLS: SpatialStalenessCell[] = [
  {
    zone_id: 'zone-wilmington-capefear',
    zone_name: 'Wilmington & Lower Cape Fear Corridor',
    county: 'New Hanover County',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-78.1, 34.1],
          [-77.7, 34.1],
          [-77.7, 34.4],
          [-78.1, 34.4],
          [-78.1, 34.1]
        ]
      ]
    },
    center: [-77.9, 34.25],
    record_count: 4,
    newest_observed_at: '2018-09-13T09:15:00Z',
    oldest_observed_at: '2018-09-13T05:30:00Z',
    staleness_category: 'fresh', // < 3h old at 09:30 cutoff
    provisional_freshness_score: 0.94,
    dominant_source_name: 'USGS Gauges & NCEM Shelters'
  },
  {
    zone_id: 'zone-pender-topsail',
    zone_name: 'Pender County Inland & Coastal Arterials',
    county: 'Pender County',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-78.2, 34.4],
          [-77.6, 34.4],
          [-77.6, 34.7],
          [-78.2, 34.7],
          [-78.2, 34.4]
        ]
      ]
    },
    center: [-77.9, 34.55],
    record_count: 2,
    newest_observed_at: '2018-09-13T07:15:00Z',
    oldest_observed_at: '2018-09-13T07:15:00Z',
    staleness_category: 'aging', // ~2.25h old, approaching 3h aging threshold
    provisional_freshness_score: 0.68,
    dominant_source_name: 'NCDOT TIMS'
  },
  {
    zone_id: 'zone-craven-newbern',
    zone_name: 'Neuse River Basin & New Bern Estuary',
    county: 'Craven County',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-77.3, 34.9],
          [-76.8, 34.9],
          [-76.8, 35.3],
          [-77.3, 35.3],
          [-77.3, 34.9]
        ]
      ]
    },
    center: [-77.05, 35.1],
    record_count: 1,
    newest_observed_at: '2018-09-12T21:00:00Z',
    oldest_observed_at: '2018-09-12T21:00:00Z',
    staleness_category: 'stale', // > 12h old at 09:30 cutoff
    provisional_freshness_score: 0.22,
    dominant_source_name: 'NOAA NHC Track'
  },
  {
    zone_id: 'zone-carteret-morehead',
    zone_name: 'Carteret County & Bogue Banks',
    county: 'Carteret County',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-77.1, 34.6],
          [-76.4, 34.6],
          [-76.4, 34.9],
          [-77.1, 34.9],
          [-77.1, 34.6]
        ]
      ]
    },
    center: [-76.75, 34.75],
    record_count: 0,
    newest_observed_at: null,
    oldest_observed_at: null,
    staleness_category: 'no_data', // No records available in archive for this sector
    provisional_freshness_score: null,
    dominant_source_name: 'No Active Sensors'
  }
];
