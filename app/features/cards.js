// selfExpiringForward: a shareable image that states, in its own pixels, when it was true ("As of 10:15") and
// when it will probably no longer be ("Likely stale by about 12:15"), with a QR code to the live version.
// A copy of the image cannot be updated, but it can say that it will need to be. The frozen items are kept in
// workspace.share_cards so a later screenshot of the card can be recognised and compared with the present.
import { randomInt, createHash } from 'node:crypto';
import qrcode from 'qrcode-generator';
import { fmtWhen, fmtClock, roundDownMs, MIN } from './time.js';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_PATTERN = /^FF-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
export const makeCode = () => `FF-${Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;
// Tolerates what people type or an OCR returns: lower case, spaces, a missing dash. The alphabet has no 0/O/1/I/L,
// so a code containing one of those was misread and is rejected rather than "corrected" into a different card.
export function normalizeCode(text) {
  const m = String(text ?? '').toUpperCase().replace(/[\s_]/g, '').match(/FF-?([A-Z0-9]{8})/);
  if (!m) return null;
  const code = `FF-${m[1]}`;
  return CODE_PATTERN.test(code) ? code : null;
}

// Fixed phrases per language. These are not model output; they are reviewed text. Names and values come from the
// evidence as they are. (Native-speaker review is listed in docs/public-features.md.)
export const STRINGS = {
  en: { asOf: 'As of {time}', staleBy: 'Likely stale by about {time}', scan: 'Scan for the live version', note: 'A snapshot, not a safety assessment.', reported: 'reported {time}', alreadyStale: 'Some items were already past their freshness limit' },
  hi: { asOf: '{time} तक की जानकारी', staleBy: 'लगभग {time} तक पुरानी हो सकती है', scan: 'ताज़ा स्थिति के लिए QR स्कैन करें', note: 'यह एक स्नैपशॉट है, सुरक्षा का आकलन नहीं।', reported: 'रिपोर्ट: {time}', alreadyStale: 'कुछ जानकारी पहले ही पुरानी हो चुकी थी' },
  kn: { asOf: '{time} ವರೆಗಿನ ಮಾಹಿತಿ', staleBy: 'ಸುಮಾರು {time} ವೇಳೆಗೆ ಹಳೆಯದಾಗಬಹುದು', scan: 'ಇತ್ತೀಚಿನ ಸ್ಥಿತಿಗಾಗಿ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', note: 'ಇದು ಒಂದು ಸ್ನ್ಯಾಪ್‌ಶಾಟ್, ಸುರಕ್ಷತೆಯ ಮೌಲ್ಯಮಾಪನವಲ್ಲ.', reported: 'ವರದಿ: {time}', alreadyStale: 'ಕೆಲವು ಮಾಹಿತಿ ಈಗಾಗಲೇ ಹಳೆಯದಾಗಿತ್ತು' },
  ja: { asOf: '{time} 時点の情報', staleBy: '{time} 頃には古くなる可能性があります', scan: '最新の状況はQRコードから', note: 'これは時点の記録であり、安全性の評価ではありません。', reported: '報告: {time}', alreadyStale: '一部はすでに有効期間を過ぎていました' }
};
const T = (lang, key, time = '') => (STRINGS[lang] ?? STRINGS.en)[key].replace('{time}', time);

// --- what goes on a card -----------------------------------------------------------------------------
export function chooseItems(items, { entityKeys, max }) {
  const wanted = new Set(entityKeys);
  const rank = { fresh: 0, stale: 1, unconfirmed: 2, unknown_time: 3, no_rule: 4, no_report: 9 };
  // Only items with something to say: a place with nothing reported, or only unreviewed reports, has no value to print.
  return items.filter(i => wanted.has(i.entity_key) && i.value !== null)
    .sort((a, b) => (rank[a.state] ?? 5) - (rank[b.state] ?? 5) || a.name.localeCompare(b.name))
    .slice(0, max);
}
export const freeze = item => ({
  id: item.id, entity_key: item.entity_key, name: item.name, variable_key: item.variable_key, variable_name: item.variable_name,
  value: item.value, raw_value: item.raw_value, state: item.state, claim_id: item.claim_id, observed_end: item.observed_end,
  limit_seconds: item.limit_seconds, stale_at: item.stale_at, source: item.source,
  disputed: item.conflict?.kind === 'disagreement'
});
// The card as a whole goes stale when its first still-fresh item does. Rounded DOWN (earlier is the cautious
// error) and never before the card's own as-of time.
export function staleBy(frozen, asOfMs, roundMinutes) {
  const times = frozen.filter(i => i.state === 'fresh' && i.stale_at).map(i => Date.parse(i.stale_at));
  if (!times.length) return null;
  return Math.max(asOfMs, roundDownMs(Math.min(...times), roundMinutes));
}
export const fingerprint = frozen => createHash('sha256').update(JSON.stringify(frozen)).digest('hex');

// --- comparing a card with the present ------------------------------------------------------------------
export function compareCard(card, liveItems, { tz, nowMs }) {
  const live = new Map(liveItems.map(i => [i.id, i]));
  const changed = [];
  let unchanged = 0;
  for (const was of card.items) {
    const now = live.get(was.id);
    const when = ms => fmtWhen(ms, tz, nowMs);
    if (!now || now.state === 'no_report') { changed.push({ id: was.id, name: was.name, kind: 'gone', text: `${was.name}: ${was.variable_name} ${was.value} is no longer in the current picture.` }); continue; }
    const changedValue = now.raw_value !== was.raw_value && ['fresh', 'stale', 'no_rule'].includes(now.state);
    if (changedValue) changed.push({ id: was.id, name: was.name, kind: 'changed', was: was.value, now: now.value,
      text: `${was.name}: ${was.variable_name} was ${was.value}, now ${now.value} (${when(Date.parse(now.observed_end))}).` });
    else if (now.expired) changed.push({ id: was.id, name: was.name, kind: 'expired', text: `${was.name}: the ${was.variable_name} report has expired.` });
    else if (was.state === 'fresh' && now.state === 'stale') changed.push({ id: was.id, name: was.name, kind: 'went_stale', text: `${was.name}: ${was.variable_name} ${was.value} has passed its freshness limit; nothing newer has arrived.` });
    else if (now.conflict?.kind === 'disagreement' && !was.disputed) changed.push({ id: was.id, name: was.name, kind: 'disputed', text: `${was.name}: sources now disagree about ${was.variable_name}.` });
    else unchanged++;
  }
  const asOfMs = Date.parse(card.as_of), staleMs = card.stale_by ? Date.parse(card.stale_by) : null;
  const pastLimit = staleMs !== null && nowMs >= staleMs;
  return {
    code: card.code, as_of: card.as_of, stale_by: card.stale_by, age_seconds: Math.max(0, Math.round((nowMs - asOfMs) / 1000)),
    state: changed.length ? 'changed' : pastLimit ? 'past_limit' : 'unchanged',
    changed, unchanged,
    headline: changed.length
      ? `This is our ${fmtClock(asOfMs, tz)} card. ${changed.length} of ${card.items.length} item${card.items.length === 1 ? '' : 's'} ${changed.length === 1 ? 'has' : 'have'} changed since.`
      : pastLimit ? `This is our ${fmtClock(asOfMs, tz)} card. It is past the time it was expected to go stale (${fmtClock(staleMs, tz)}); nothing in it has changed in our records, but it should be checked.`
        : `This is our ${fmtClock(asOfMs, tz)} card. Nothing in it has changed in our records yet.`
  };
}

// --- the image ----------------------------------------------------------------------------------------------
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const cjk = ch => /[぀-ヿ㐀-鿿가-힯]/.test(ch);
function wrap(text, maxUnits) {
  const lines = []; let line = '', units = 0;
  for (const word of String(text).split(/(\s+)/)) {
    const w = [...word].reduce((n, ch) => n + (cjk(ch) ? 2 : 1), 0);
    if (units + w > maxUnits && line.trim()) { lines.push(line.trim()); line = ''; units = 0; }
    line += word; units += w;
    while (units > maxUnits) { // a single long word or unbroken CJK text
      let cut = 0, u = 0; for (const ch of line) { u += cjk(ch) ? 2 : 1; if (u > maxUnits) break; cut += ch.length; }
      lines.push(line.slice(0, cut)); line = line.slice(cut); units = [...line].reduce((n, ch) => n + (cjk(ch) ? 2 : 1), 0);
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}
function qrPath(url, cell = 4) {
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const n = qr.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c * cell} ${r * cell}h${cell}v${cell}h-${cell}z`;
  return { d, size: n * cell };
}

export function renderCardSvg(card, { incidentName, tz, url }) {
  const lang = STRINGS[card.language] ? card.language : 'en';
  const asOfMs = Date.parse(card.as_of), staleMs = card.stale_by ? Date.parse(card.stale_by) : null;
  const W = 640, pad = 28, font = "system-ui, 'Noto Sans', 'Noto Sans Devanagari', 'Noto Sans Kannada', 'Noto Sans JP', sans-serif";
  const out = []; let y = 0;
  const text = (x, size, weight, fill, s, anchor = 'start') => out.push(`<text x="${x}" y="${y}" font-family="${esc(font)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`);
  y = 44; text(pad, 14, 600, '#5b6472', `FeelFree · ${incidentName}`);
  y += 44; text(pad, 32, 700, '#111827', T(lang, 'asOf', fmtWhen(asOfMs, tz, asOfMs)));
  y += 34;
  if (staleMs !== null) text(pad, 22, 700, '#b45309', T(lang, 'staleBy', fmtWhen(staleMs, tz, asOfMs)));
  else text(pad, 18, 600, '#b45309', T(lang, 'alreadyStale'));
  y += 14; out.push(`<line x1="${pad}" y1="${y}" x2="${W - pad}" y2="${y}" stroke="#d1d5db" stroke-width="1"/>`);
  for (const it of card.items) {
    y += 30; text(pad, 20, 700, '#111827', it.name);
    const reported = it.observed_end ? `${T(lang, 'reported', fmtWhen(Date.parse(it.observed_end), tz, asOfMs))}` : '';
    const stale = it.state === 'stale' ? ' ⚠' : '';
    for (const l of wrap(`${it.variable_name}: ${it.value ?? ''}${stale}  ${reported}`, 52)) { y += 24; text(pad, 17, 400, it.state === 'stale' ? '#92400e' : '#374151', l); }
  }
  y += 28;
  const qr = qrPath(url, 4), top = y;
  out.push(`<g transform="translate(${W - pad - qr.size - 8},${top + 8})"><rect x="-8" y="-8" width="${qr.size + 16}" height="${qr.size + 16}" fill="#ffffff" stroke="#d1d5db"/><path d="${qr.d}" fill="#000000"/></g>`);
  y = top + 24; text(pad, 17, 600, '#111827', T(lang, 'scan'));
  y += 26; text(pad, 20, 700, '#111827', card.code);
  for (const l of wrap(T(lang, 'note'), 30)) { y += 24; text(pad, 14, 400, '#5b6472', l); }
  const H = Math.max(y, top + qr.size + 40) + 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${incidentName}. ${T(lang, 'asOf', fmtClock(asOfMs, tz))}`)}"><rect width="${W}" height="${H}" fill="#ffffff"/>${out.join('')}</svg>`;
}
