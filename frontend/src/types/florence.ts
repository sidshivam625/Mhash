/**
 * Hurricane Florence (2018) Demonstration Data Contract
 *
 * Requirements:
 * 1. Independent timestamps: observed_at, published_at, available_at, retrieved_at.
 *    Unknown timestamps must remain null. Do not substitute or fabricate availability times.
 * 2. Record metadata: source identity/URL, provenance SHA-256, geometry,
 *    revisions, supporting/conflicting records, and verification_status (default unknown).
 * 3. Provisional freshness interface: { score, evaluated_at, model_version }.
 */

export type VerificationStatus = 'unknown' | 'verified' | 'unverified' | 'disputed';

export type FlorenceRecordType =
  | 'storm_advisory'
  | 'river_gauge'
  | 'road_closure'
  | 'shelter_status'
  | 'field_report';

export interface SourceMetadata {
  id: string;
  name: string;
  url: string;
  authority_tier?: 'official_meteorological' | 'calibrated_sensor' | 'transport_authority' | 'emergency_management' | 'crowdsourced';
}

export interface ProvenanceMetadata {
  sha256: string;
  archive_file?: string;
  byte_size?: number;
}

export interface ProvisionalFreshness {
  score: number;             // 0.0 (stale) to 1.0 (fresh)
  evaluated_at: string;      // ISO 8601
  model_version: string;     // e.g. "provisional-v0.1-unapproved"
  half_life_hours?: number;
  assumptions?: string;
}

export interface GeoJsonGeometry {
  type: 'Point' | 'LineString' | 'Polygon';
  coordinates: [number, number] | [number, number][] | [number, number][][];
}

export interface FlorenceRecord {
  id: string;
  incident_id: string;
  record_type: FlorenceRecordType;
  source: SourceMetadata;
  observed_at: string | null;   // Physical observation time
  published_at: string | null;  // Upstream source release time
  available_at: string | null;  // Platform ingestion / historical replay gate
  retrieved_at: string;         // Local download / archive capture time
  geometry: GeoJsonGeometry | null;
  payload: Record<string, any>;
  verification_status: VerificationStatus;
  revision_of: string | null;
  supports: string[];
  conflicts_with: string[];
  provenance: ProvenanceMetadata;
  freshness: ProvisionalFreshness | null;
}

export interface DatasetArchiveMeta {
  dataset_id: string;
  dataset_name: string;
  incident_id: string;
  retrieved_at: string;
  integrity_status: 'archive_download_verified' | 'synthetic_fixture';
  archive_sha256: string;
  normalization_status: 'raw_download_archive'; // NOT yet a production normalized dataset
  known_limitations: string[];
}

export interface SpatialStalenessCell {
  zone_id: string;
  zone_name: string;
  county: string;
  geometry: {
    type: 'Polygon';
    coordinates: number[][][];
  };
  center: [number, number];
  record_count: number;
  newest_observed_at: string | null;
  oldest_observed_at: string | null;
  staleness_category: 'fresh' | 'aging' | 'stale' | 'no_data';
  provisional_freshness_score: number | null;
  dominant_source_name?: string;
}
