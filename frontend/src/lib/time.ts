// Time formatting for the incident's own time zone. The server prints card times in that zone, so the screen must too,
// otherwise a card that says "10:15 IST" and a page that says "04:45" look like a disagreement.

/** Intl names many zones only as "GMT+5:30"; people there say IST or JST. */
const ZONE_NAMES: Record<string, string> = { 'Asia/Kolkata': 'IST', 'Asia/Calcutta': 'IST', 'Asia/Tokyo': 'JST' };

export function formatClock(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return 'unknown time';
  const text = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' })
    .format(new Date(iso));
  const name = ZONE_NAMES[timeZone];
  return name ? text.replace(/ GMT[+-][\d:]+$/, ` ${name}`) : text;
}

const localDay = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));

/** Clock time, with the date added when it is not the same local day as `referenceIso`. */
export function formatWhen(iso: string | null | undefined, timeZone: string, referenceIso: string = new Date().toISOString()): string {
  if (!iso) return 'unknown time';
  if (localDay(iso, timeZone) === localDay(referenceIso, timeZone)) return formatClock(iso, timeZone);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(new Date(iso));
  return `${date}, ${formatClock(iso, timeZone)}`;
}

/** "just now", "40 min ago", "3.2 h ago", "3 days ago". */
export function formatAgo(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return 'unknown age';
  const s = Math.max(0, seconds);
  if (s < 90) return 'just now';
  if (s < 90 * 60) return `${Math.round(s / 60)} min ago`;
  if (s < 48 * 3600) {
    const hours = s / 3600;
    return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h ago`;
  }
  return `${Math.round(s / 86400)} days ago`;
}

/** A duration without "ago": "30 min", "3 h". */
export function formatDuration(seconds: number | null | undefined): string {
  return formatAgo(seconds).replace(/ ago$/, '').replace('just now', 'under 2 min');
}

/** Value for <input type="datetime-local"> in the viewer's own zone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
