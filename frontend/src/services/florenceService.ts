import { FlorenceRecord, DatasetArchiveMeta, SpatialStalenessCell } from '../types/florence';
import { FLORENCE_ARCHIVE_META, MOCK_FLORENCE_RECORDS, MOCK_FLORENCE_STALENESS_CELLS } from '../mocks/florence.mock';
import { simulateNetworkDelay, ApiResponse } from './apiClient';

export interface FlorenceReplayResult {
  records: FlorenceRecord[];
  unknownAvailabilityRecords: FlorenceRecord[];
  suppressedFutureCount: number;
  totalDatasetCount: number;
  cutoffTime: string;
}

export interface SpatialStalenessResult {
  cells: SpatialStalenessCell[];
  thresholds: {
    freshHours: number;
    agingHours: number;
    staleHours: number;
  };
  disclaimer: string;
}

export const florenceService = {
  /**
   * Fetch archive provenance, integrity hash, and download notices.
   */
  async getArchiveMeta(): Promise<ApiResponse<DatasetArchiveMeta>> {
    return simulateNetworkDelay(FLORENCE_ARCHIVE_META, 80);
  },

  /**
   * Retrieve records gated strictly by replay cutoff timestamp.
   *
   * STRICT TEMPORAL INTEGRITY RULE:
   * 1. Records with available_at > cutoffTime are suppressed to prevent future data leakage.
   * 2. Records with available_at === null are preserved in unknownAvailabilityRecords
   *    and NEVER given a fabricated availability timestamp.
   */
  async getRecords(cutoffTimeIso?: string): Promise<ApiResponse<FlorenceReplayResult>> {
    const cutoffMs = cutoffTimeIso ? new Date(cutoffTimeIso).getTime() : Infinity;

    const availableRecords: FlorenceRecord[] = [];
    const unknownAvailabilityRecords: FlorenceRecord[] = [];
    let suppressedFutureCount = 0;

    for (const record of MOCK_FLORENCE_RECORDS) {
      if (record.available_at === null) {
        // Unknown availability time is handled separately
        unknownAvailabilityRecords.push(record);
      } else {
        const availMs = new Date(record.available_at).getTime();
        if (availMs <= cutoffMs) {
          availableRecords.push(record);
        } else {
          suppressedFutureCount++;
        }
      }
    }

    return simulateNetworkDelay(
      {
        records: availableRecords,
        unknownAvailabilityRecords,
        suppressedFutureCount,
        totalDatasetCount: MOCK_FLORENCE_RECORDS.length,
        cutoffTime: cutoffTimeIso || new Date().toISOString()
      },
      120
    );
  },

  /**
   * Retrieve spatial staleness cells for geographic zones.
   * Documents the spatial cell definition, time window, and handling of missing timestamps.
   */
  async getSpatialStalenessGrid(cutoffTimeIso: string): Promise<ApiResponse<SpatialStalenessResult>> {
    const cutoffMs = new Date(cutoffTimeIso).getTime();

    // Dynamically recalculate staleness category based on cutoff time
    const computedCells = MOCK_FLORENCE_STALENESS_CELLS.map((cell) => {
      if (!cell.newest_observed_at) {
        return {
          ...cell,
          staleness_category: 'no_data' as const,
          provisional_freshness_score: null
        };
      }

      const observedMs = new Date(cell.newest_observed_at).getTime();
      const ageHours = (cutoffMs - observedMs) / (1000 * 60 * 60);

      let category: 'fresh' | 'aging' | 'stale' | 'no_data' = 'fresh';
      let score: number = 1.0;

      if (ageHours < 0) {
        // Observed in future relative to cutoff; cell has no data yet at this cutoff
        category = 'no_data';
        score = 0;
      } else if (ageHours < 3.0) {
        category = 'fresh';
        score = Math.max(0.7, 1.0 - (ageHours / 3.0) * 0.3);
      } else if (ageHours < 6.0) {
        category = 'aging';
        score = Math.max(0.3, 0.7 - ((ageHours - 3.0) / 3.0) * 0.4);
      } else {
        category = 'stale';
        score = Math.max(0.05, 0.3 * Math.exp(-0.2 * (ageHours - 6.0)));
      }

      return {
        ...cell,
        staleness_category: category,
        provisional_freshness_score: Number(score.toFixed(2))
      };
    });

    return simulateNetworkDelay(
      {
        cells: computedCells,
        thresholds: {
          freshHours: 3.0,
          agingHours: 6.0,
          staleHours: 12.0
        },
        disclaimer:
          'MOCK / PROVISIONAL: Spatial staleness is computed on demo sector bounds. Not validated by backend hydrologic models.'
      },
      100
    );
  }
};
