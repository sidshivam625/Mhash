import type { EvidenceRecord } from '../types/evidence';

/** Return the newest valid observation without mutating the source list. */
export function latestEvidence(records: EvidenceRecord[]): EvidenceRecord | null {
  return records
    .filter((record) => Number.isFinite(Date.parse(record.observedAt)))
    .reduce<EvidenceRecord | null>((latest, record) => {
      if (!latest || Date.parse(record.observedAt) > Date.parse(latest.observedAt)) return record;
      return latest;
    }, null);
}
