import { describe, expect, it } from 'vitest';
import { formatAgo, formatClock, formatDuration, formatWhen } from './time';
import { plusCode } from './plusCode';
import { distanceMeters, distanceText, distanceToGeometry, nearest, pointInGeometry, zonesContaining } from './geo';
import { decideAlerts, nextStaleAt, type Memory } from './alerts';
import { downsample, floatToPcm16, pcm16ToFloat } from './audio';
import { readJson, writeJson } from './storage';
import { evidenceValue, meaningOnlyCount, scopeLabel } from './evidence';
import type { Bootstrap } from '@/api/types/workspace';
import type { Entity } from '@/api/types/workspace';

describe('evidence scope', () => {
  it('names road direction and section while preserving other qualifiers', () => {
    expect(scopeLabel('direction=eastbound;section=bridge approach')).toBe('eastbound · bridge approach');
    expect(scopeLabel('lane=2;direction=westbound')).toBe('lane: 2 · westbound');
  });
});

describe('search explanation', () => {
  it('counts only candidates found without a word or source-reference match', () => {
    expect(meaningOnlyCount([
      { matched_by: ['semantic'] }, { matched_by: ['semantic', 'lexical'] },
      { matched_by: ['semantic', 'provenance'] }, { matched_by: ['lexical'] }
    ])).toBe(1);
  });
});

describe('time', () => {
  it('names the zones we serve instead of GMT offsets', () => {
    expect(formatClock('2026-10-14T04:45:00Z', 'Asia/Kolkata')).toBe('10:15 IST');
    expect(formatClock('2026-10-14T01:15:00Z', 'Asia/Tokyo')).toBe('10:15 JST');
    expect(formatClock('2026-10-14T10:15:00Z', 'UTC')).toBe('10:15 UTC');
    expect(formatClock(null, 'UTC')).toBe('unknown time');
  });
  it('adds the date only when the local day differs from the reference', () => {
    const ref = '2026-10-14T12:00:00Z';
    expect(formatWhen('2026-10-14T10:15:00Z', 'UTC', ref)).toBe('10:15 UTC');
    expect(formatWhen('2026-10-13T10:15:00Z', 'UTC', ref)).toBe('13 Oct, 10:15 UTC');
  });
  it('reads ages as plain language', () => {
    expect(formatAgo(20)).toBe('just now');
    expect(formatAgo(40 * 60)).toBe('40 min ago');
    expect(formatAgo(3 * 3600)).toBe('3 h ago');
    expect(formatAgo(3 * 86400)).toBe('3 days ago');
    expect(formatAgo(null)).toBe('unknown age');
    expect(formatDuration(3 * 3600)).toBe('3 h');
  });
});

describe('plusCode', () => {
  it('matches the published reference code', () => {
    expect(plusCode(37.4220, -122.0841)).toBe('849VCWC8+R9');
  });
  it('always produces 8 + 2 characters from the code alphabet', () => {
    expect(plusCode(26.2, 91.7)).toMatch(/^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2}$/);
  });
  it('rejects non-numbers', () => {
    expect(() => plusCode(NaN, 0)).toThrow(RangeError);
  });
});

const square = { type: 'Polygon', coordinates: [[[0, 0], [0, 0.02], [0.02, 0.02], [0.02, 0], [0, 0]]] };
const road = { type: 'LineString', coordinates: [[0.03, 0.01], [0.05, 0.01]] };
const places: Entity[] = [
  { entity_key: 'zone', name: 'Village', entity_type: 'evacuation_zone', geometry: square },
  { entity_key: 'road', name: 'Hill Road', entity_type: 'road', geometry: road },
  { entity_key: 'shelter', name: 'School', entity_type: 'shelter', geometry: { type: 'Point', coordinates: [0.06, 0.01] } },
  { entity_key: 'nogeom', name: 'Ghost', entity_type: 'road', geometry: null }
];

describe('geo', () => {
  it('measures great-circle distance', () => {
    expect(Math.abs(distanceMeters([0, 0], [0, 1]) - 111195)).toBeLessThan(200);
  });
  it('knows which zone a point is inside', () => {
    expect(pointInGeometry([0.01, 0.01], square)).toBe(true);
    expect(pointInGeometry([0.03, 0.01], square)).toBe(false);
    expect(zonesContaining([0.01, 0.01], places).map(z => z.entity_key)).toEqual(['zone']);
    expect(distanceToGeometry([0.01, 0.01], square)).toBe(0);
  });
  it('finds distance to a road and the nearest places, ignoring places without geometry', () => {
    const d = distanceToGeometry([0.04, 0.0105], road);
    expect(d).toBeGreaterThan(50); expect(d).toBeLessThan(60);
    expect(nearest([0.045, 0.01], places, { max: 2 }).map(p => p.entity_key)).toEqual(['road', 'shelter']);
    expect(nearest([0.045, 0.01], places, { types: ['shelter'] }).map(p => p.entity_key)).toEqual(['shelter']);
    expect(nearest([0.045, 0.01], places, { withinMeters: 10 })).toHaveLength(1);
  });
  it('words distances for people', () => {
    expect(distanceText(420)).toBe('420 m'); expect(distanceText(1500)).toBe('1.5 km'); expect(distanceText(25000)).toBe('25 km');
  });
});

const NOW = Date.parse('2026-10-14T12:00:00Z');
const item = (o: Record<string, unknown> = {}) => ({
  id: 'r|a|', name: 'Bridge Road', variable_name: 'Accessibility', state: 'fresh' as const, value: 'open', raw_value: 'open' as string | number | null,
  claim_id: 1 as number | null, stale_at: '2026-10-14T14:00:00Z' as string | null, expired: false, conflict: null as unknown, ...o
});

describe('alerts', () => {
  it('first sighting only sets the baseline', () => {
    const r = decideAlerts({}, [item()], NOW);
    expect(r.alerts).toEqual([]); expect(r.next['r|a|']?.raw).toBe('open');
  });
  it('a changed value alerts once; the same report again does not', () => {
    const base = decideAlerts({}, [item()], NOW).next;
    const changed = item({ value: 'closed', raw_value: 'closed', claim_id: 2 });
    const a = decideAlerts(base, [changed], NOW);
    expect(a.alerts).toHaveLength(1); expect(a.alerts[0]?.text).toMatch(/was open, now closed/);
    expect(decideAlerts(a.next, [changed], NOW).alerts).toHaveLength(0);
  });
  it('a re-confirmation with the same value is silent', () => {
    const base = decideAlerts({}, [item()], NOW).next;
    expect(decideAlerts(base, [item({ claim_id: 7 })], NOW).alerts).toHaveLength(0);
  });
  it('crossing the freshness limit alerts exactly once, even when the server state lags the clock', () => {
    const base = decideAlerts({}, [item()], NOW).next;
    const later = NOW + 3 * 3600e3;
    const a = decideAlerts(base, [item()], later);
    expect(a.alerts.map(x => x.kind)).toEqual(['went_stale']);
    expect(decideAlerts(a.next, [item({ state: 'stale' })], later + 60000).alerts).toHaveLength(0);
  });
  it('a new report after going stale restarts the clock silently, and can go stale again', () => {
    let memory: Memory = decideAlerts({}, [item()], NOW).next;
    memory = decideAlerts(memory, [item({ state: 'stale' })], NOW + 4 * 3600e3).next;
    const fresh = item({ claim_id: 9, stale_at: '2026-10-14T20:00:00Z' });
    const r = decideAlerts(memory, [fresh], NOW + 5 * 3600e3);
    expect(r.alerts).toHaveLength(0);
    expect(decideAlerts(r.next, [fresh], NOW + 9 * 3600e3).alerts.map(a => a.kind)).toEqual(['went_stale']);
  });
  it('expiry and new disagreement alert', () => {
    const base = decideAlerts({}, [item()], NOW).next;
    const a = decideAlerts(base, [item({ expired: true, conflict: { kind: 'disagreement' } })], NOW);
    expect(a.alerts.map(x => x.kind).sort()).toEqual(['conflict', 'expired']);
  });
  it('points at the earliest upcoming staleness crossing', () => {
    const items = [{ stale_at: '2026-10-14T13:00:00Z' }, { stale_at: '2026-10-14T12:30:00Z' }, { stale_at: '2026-10-14T11:00:00Z' }, { stale_at: null }];
    expect(nextStaleAt(items, NOW)).toBe(Date.parse('2026-10-14T12:30:00Z'));
    expect(nextStaleAt([], NOW)).toBeNull();
  });
});

describe('audio', () => {
  it('downsamples by averaging and keeps the sample count proportional', () => {
    const out = downsample(new Float32Array([1, 1, 1, -1, -1, -1]), 48000, 16000);
    expect(Array.from(out)).toEqual([1, -1]);
    const same = new Float32Array([0.5]);
    expect(downsample(same, 16000)).toBe(same);
  });
  it('round-trips PCM16 within quantisation error and clips out-of-range input', () => {
    const pcm = floatToPcm16(new Float32Array([0, 0.5, -0.5, 2, -2]));
    expect(pcm[3]).toBe(0x7fff); expect(pcm[4]).toBe(-0x8000);
    const back = pcm16ToFloat(pcm.buffer as ArrayBuffer);
    expect(Math.abs((back[1] as number) - 0.5)).toBeLessThan(1e-3);
  });
  it('ignores a trailing odd byte rather than throwing', () => {
    expect(pcm16ToFloat(new ArrayBuffer(3))).toHaveLength(1);
  });
});

describe('storage', () => {
  it('round-trips JSON and falls back on bad data', () => {
    expect(writeJson('k', { a: 1 })).toBe(true);
    expect(readJson('k', null)).toEqual({ a: 1 });
    localStorage.setItem('bad', '{not json');
    expect(readJson('bad', 'fallback')).toBe('fallback');
    expect(readJson('missing', 7)).toBe(7);
  });
});


const bootstrap = { units: [{ unit_key: 'count', symbol: '#' }, { unit_key: 'm', symbol: 'm' }, { unit_key: 'pct', symbol: '%' }] } as Bootstrap;
describe('evidenceValue', () => {
  it('words categorical values and attaches units sensibly', () => {
    expect(evidenceValue(bootstrap, { value_text: 'full_intake_paused', value_num: null, unit_key: null })).toBe('full intake paused');
    expect(evidenceValue(bootstrap, { value_text: null, value_num: 3.2, unit_key: 'm' })).toBe('3.2 m');
    expect(evidenceValue(bootstrap, { value_text: null, value_num: 40, unit_key: 'pct' })).toBe('40%');
    expect(evidenceValue(bootstrap, { value_text: null, value_num: 12, unit_key: 'count' })).toBe('12');
    expect(evidenceValue(bootstrap, null)).toBe('No confirmed report');
  });
});

import { heatClass, linear, log, readCurve, ticks } from './insight';
import type { DecayCurve } from '@/api/types/insight';

describe('insight helpers', () => {
  it('scales map a domain onto a range, linearly and logarithmically', () => {
    expect(linear([0, 10], [100, 200])(5)).toBe(150);
    expect(ticks([0, 10], 3)).toEqual([0, 5, 10]);
    const l = log([60, 86400], [0, 100]);
    expect(l(60)).toBeCloseTo(0); expect(l(86400)).toBeCloseTo(100);
    expect(l(Math.sqrt(60 * 86400))).toBeCloseTo(50);
  });
  it('classifies report age relative to its own freshness limit', () => {
    expect(heatClass(null, 1800)).toBe('none');
    expect(heatClass(600, 1800)).toBe('fresh');
    expect(heatClass(1500, 1800)).toBe('aging');
    expect(heatClass(3600, 1800)).toBe('stale');
    expect(heatClass(10000, 1800)).toBe('old');
    expect(heatClass(99999, null)).toBe('fresh');      // no limit defined: not called stale
  });
  const curve = (o: Partial<DecayCurve>): DecayCurve => ({ variable_key: 'v', name: 'V', entity_type: 'road', limit_seconds: 1800, threshold_basis: 'product_rule', pairs: 100, copies_excluded: 0, bins: [],
    half_life_seconds: null, persistence_age_seconds: null, agreement_at_limit: 0.96, measured_from_s: 600, measured_to_s: 80000, rate_at_shortest: 0.9, verdict: 'stricter_than_needed', ...o });
  it('words each verdict without overstating it', () => {
    expect(readCurve(curve({}), 0.9)).toMatch(/96% .* stricter than the evidence requires/);
    expect(readCurve(curve({ verdict: 'noisy_reports', rate_at_shortest: 0.55 }), 0.9)).toMatch(/cannot say whether the 30 min limit is right/);
    expect(readCurve(curve({ verdict: 'limit_shorter_than_measurable', rate_at_shortest: 0.85 }), 0.9)).toMatch(/cannot be measured/);
    expect(readCurve(curve({ verdict: 'looser_than_needed', agreement_at_limit: 0.5, rate_at_shortest: 0.97 }), 0.9)).toMatch(/may be too loose/);
    expect(readCurve(curve({ verdict: 'not_enough_data' }), 0.9)).toMatch(/Not enough/);
  });
});
