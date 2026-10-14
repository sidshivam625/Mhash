import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTime, fmtClock, fmtWhen, agoText, fromZoned, zonedParts, roundDownMs, validTimeZone, startOfLocalDay } from '../features/time.js';
import { plusCode } from '../public/olc.js';

const REF = Date.parse('2026-10-14T12:00:00Z');

test('time zone conversion is exact, including half-hour offsets', () => {
  assert.equal(new Date(fromZoned(2026, 10, 14, 10, 15, 'Asia/Kolkata')).toISOString(), '2026-10-14T04:45:00.000Z');
  assert.equal(new Date(fromZoned(2026, 10, 14, 10, 15, 'Asia/Tokyo')).toISOString(), '2026-10-14T01:15:00.000Z');
  assert.deepEqual(zonedParts(Date.parse('2026-10-14T04:45:00Z'), 'Asia/Kolkata'), { y: 2026, m: 10, d: 14, h: 10, min: 15 });
  assert.equal(new Date(startOfLocalDay(REF, 'Asia/Kolkata')).toISOString(), '2026-10-13T18:30:00.000Z');
  assert.ok(validTimeZone('Asia/Kolkata') && !validTimeZone('Mars/Olympus'));
});

test('clock formatting names the zone and adds the date only when the day differs', () => {
  assert.match(fmtClock(Date.parse('2026-10-14T10:15:00Z'), 'UTC'), /^10:15 UTC$/);
  assert.match(fmtWhen(Date.parse('2026-10-13T10:15:00Z'), 'UTC', REF), /^13 Oct, 10:15 UTC$/);
  assert.equal(fmtWhen(Date.parse('2026-10-14T10:15:00Z'), 'UTC', REF), '10:15 UTC');
  assert.equal(roundDownMs(Date.parse('2026-10-14T12:17:59Z'), 5), Date.parse('2026-10-14T12:15:00Z'));
});

test('ages read as plain language', () => {
  assert.equal(agoText(20), 'just now');
  assert.equal(agoText(40 * 60), '40 min');
  assert.equal(agoText(3 * 3600), '3 h');
  assert.equal(agoText(3 * 86400), '3 days');
  assert.equal(agoText(null), 'an unknown time');
});

test('normalizeTime handles clock times, relative phrases and day-parts', () => {
  let r = normalizeTime('Update since 10:15 the road is closed', REF, 'UTC');
  assert.deepEqual([r.quality, r.start_iso, r.end_iso], ['interval', '2026-10-14T10:15:00.000Z', '2026-10-14T12:00:00.000Z']);
  r = normalizeTime('as of 09:30 road open', REF, 'UTC');
  assert.deepEqual([r.quality, r.start_iso], ['exact', '2026-10-14T09:30:00.000Z']);
  r = normalizeTime('closed 3 hours ago', REF, 'UTC');
  assert.equal(r.quality, 'inferred'); assert.ok(r.start < REF - 2 * 3600e3 && r.end > REF - 4 * 3600e3 && r.end <= REF);
  r = normalizeTime('flooded this morning', Date.parse('2026-10-14T08:00:00Z'), 'Asia/Kolkata');   // 13:30 IST
  assert.deepEqual([r.start_iso, r.end_iso], ['2026-10-14T00:30:00.000Z', '2026-10-14T06:30:00.000Z']);
  r = normalizeTime('it happened yesterday', REF, 'UTC');
  assert.deepEqual([r.start_iso, r.end_iso], ['2026-10-13T00:00:00.000Z', '2026-10-14T00:00:00.000Z']);
  r = normalizeTime('closed at 5pm', REF, 'UTC');
  assert.equal(r.start_iso, '2026-10-13T17:00:00.000Z');   // 17:00 today is in the future, so it must mean yesterday
  assert.equal(r.date_assumed, true);
});

test('normalizeTime never invents a time', () => {
  for (const text of ['The road is closed', 'wave height 3.45 m at the gauge', 'bridge no. 7 is flooded', 'level 12.5 and rising', '']) {
    const r = normalizeTime(text, REF, 'UTC');
    assert.equal(r.quality, 'unknown', text);
    assert.equal(r.start, null);
  }
});

test('plus codes encode offline and match the published reference code', () => {
  assert.equal(plusCode(37.4220, -122.0841), '849VCWC8+R9');
  assert.match(plusCode(26.2, 91.7), /^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2}$/);
  assert.throws(() => plusCode(NaN, 0));
});
