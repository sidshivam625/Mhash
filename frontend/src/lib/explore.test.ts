import { describe, expect, it } from 'vitest';
import { latestEvidence } from './explore';
import type { EvidenceRecord } from '../types/evidence';

const evidence = (id: string, observedAt: string) => ({ id, observedAt }) as EvidenceRecord;

describe('latestEvidence', () => {
  it('returns the most recent valid observation without changing order', () => {
    const records = [evidence('old', '2026-01-01T00:00:00Z'), evidence('new', '2026-01-02T00:00:00Z')];
    expect(latestEvidence(records)?.id).toBe('new');
    expect(records[0].id).toBe('old');
  });

  it('ignores invalid timestamps and returns null when none are valid', () => {
    expect(latestEvidence([evidence('invalid', 'not a date')])).toBeNull();
    expect(latestEvidence([])).toBeNull();
  });
});
