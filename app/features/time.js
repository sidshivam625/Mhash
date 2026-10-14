// Time helpers shared by cards, changes, silence, routes and message checking. Pure functions, no I/O.
// Rule: an unknown time stays unknown. The parser never invents a time; it returns quality "unknown".
export const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;

const dtfCache = new Map();
function dtf(tz) {
  if (!dtfCache.has(tz)) dtfCache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  return dtfCache.get(tz);
}
export function validTimeZone(tz) { try { dtf(tz); return true; } catch { return false; } }

// local wall clock minus UTC, in ms, for an instant
export function zoneOffsetMs(ms, tz) {
  const p = Object.fromEntries(dtf(tz).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function zonedParts(ms, tz) {
  const p = Object.fromEntries(dtf(tz).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute };
}
// local wall time in tz -> UTC ms (re-evaluates the offset once so DST edges land correctly)
export function fromZoned(y, m, d, h, min, tz) {
  const guess = Date.UTC(y, m - 1, d, h, min);
  let t = guess - zoneOffsetMs(guess, tz);
  t = guess - zoneOffsetMs(t, tz);
  return t;
}
export const startOfLocalDay = (ms, tz) => { const p = zonedParts(ms, tz); return fromZoned(p.y, p.m, p.d, 0, 0, tz); };

// Intl names many zones only as "GMT+5:30"; people in those places say IST or JST, so name the ones we serve.
const ZONE_NAMES = { 'Asia/Kolkata': 'IST', 'Asia/Calcutta': 'IST', 'Asia/Tokyo': 'JST' };
export function fmtClock(ms, tz = 'UTC') {
  const text = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).format(new Date(ms));
  return ZONE_NAMES[tz] ? text.replace(/ GMT[+-][\d:]+$/, ` ${ZONE_NAMES[tz]}`) : text;
}
// Clock time, with the date added when it is not the same local day as `refMs`.
export function fmtWhen(ms, tz = 'UTC', refMs = ms) {
  const same = startOfLocalDay(ms, tz) === startOfLocalDay(refMs, tz);
  if (same) return fmtClock(ms, tz);
  return `${new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(ms))}, ${fmtClock(ms, tz)}`;
}
export function agoText(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return 'an unknown time';
  const s = Math.max(0, seconds);
  if (s < 90) return 'just now';
  if (s < 90 * 60) return `${Math.round(s / 60)} min`;
  if (s < 48 * 3600) { const h = s / 3600; return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} h`; }
  return `${Math.round(s / 86400)} days`;
}
export const roundDownMs = (ms, minutes) => Math.floor(ms / (minutes * MIN)) * minutes * MIN;

const iso = ms => new Date(ms).toISOString();
const result = (start, end, quality, basis, matched, dateAssumed = false) =>
  ({ quality, basis, matched, date_assumed: dateAssumed, start: start === null ? null : start, end: end === null ? null : end, start_iso: start === null ? null : iso(start), end_iso: end === null ? null : iso(end) });
export const UNKNOWN_TIME = Object.freeze(result(null, null, 'unknown', 'none', ''));

// Turn a phrase into an interval relative to a reference time, in the incident's time zone.
// English phrases and numeric clock times only; anything else is "unknown", never a guess.
export function normalizeTime(text, refMs, tz = 'UTC') {
  const t = ` ${String(text ?? '').toLowerCase()} `;
  let m;

  if ((m = t.match(/\b(\d{1,3})\s*(min|mins|minute|minutes|hr|hrs|hour|hours)\s+ago\b/))) {
    const unit = /^h/.test(m[2]) ? HOUR : MIN, point = refMs - Number(m[1]) * unit;
    return result(point - unit / 2, Math.min(refMs, point + unit / 2), 'inferred', 'relative_ago', m[0].trim());
  }
  if ((m = t.match(/\b(just now|a moment ago|a few minutes ago|few minutes ago)\b/))) return result(refMs - 10 * MIN, refMs, 'inferred', 'relative_now', m[1]);

  const clock = t.match(/\b(since|from|as of|at|around|about)?\s*(\d{1,2}):(\d{2})\s*(am|pm)?\b/)
    ?? t.match(/\b(since|from|as of|at|around|about)?\s*(\d{1,2})\s*(am|pm)\b()/)
    ?? t.match(/\b()([01]\d|2[0-3])([0-5]\d)\s*(?:hrs|hours)\b()/);
  if (clock) {
    const lead = (clock[1] ?? '').trim();
    let h = Number(clock[2]), min = clock[3] && /^\d{2}$/.test(clock[3]) ? Number(clock[3]) : 0;
    const ap = /^(am|pm)$/.test(clock[4] ?? '') ? clock[4] : /^(am|pm)$/.test(clock[3] ?? '') ? clock[3] : '';
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h <= 23 && min <= 59) {
      const p = zonedParts(refMs, tz);
      let at = fromZoned(p.y, p.m, p.d, h, min, tz), dateAssumed = true;
      if (at > refMs + 5 * MIN) at -= DAY;               // a clock time in the future means the previous day
      if (lead === 'since' || lead === 'from') return result(at, refMs, 'interval', 'since_clock', clock[0].trim(), dateAssumed);
      return result(at, at, lead === 'as of' || lead === 'at' ? 'exact' : 'inferred', 'stated_clock_time', clock[0].trim(), dateAssumed);
    }
  }

  const day0 = startOfLocalDay(refMs, tz), at = h => day0 + h * HOUR;
  if ((m = t.match(/\b(last night|overnight)\b/))) return result(at(-4), at(5), 'inferred', 'daypart', m[1]);
  if ((m = t.match(/\bthis morning\b/))) return result(at(6), Math.min(refMs, at(12)), 'inferred', 'daypart', m[0].trim());
  if ((m = t.match(/\bthis afternoon\b/))) return result(at(12), Math.min(refMs, at(17)), 'inferred', 'daypart', m[0].trim());
  if ((m = t.match(/\b(this evening|tonight)\b/))) return result(at(17), Math.min(refMs, at(24)), 'inferred', 'daypart', m[1]);
  if ((m = t.match(/\bearlier today\b/))) return result(day0, refMs, 'inferred', 'daypart', m[0].trim());
  if ((m = t.match(/\byesterday\b/))) return result(day0 - DAY, day0, 'inferred', 'daypart', m[0].trim());
  if ((m = t.match(/\btoday\b/))) return result(day0, refMs, 'inferred', 'daypart', m[0].trim());
  return UNKNOWN_TIME;
}
