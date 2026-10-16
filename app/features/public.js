// The public-facing features, wired to the database. Everything here is read-only against evidence except card
// creation and the usage log. Each method builds on ONE shared "current picture" (snapshot -> items) so changes,
// silence, routes, cards, explanations and the checker cannot disagree about what is fresh.
import { fail, str } from '../validation.js';
import { modeOf } from '../service.js';
import { Window } from '../ai/budget.js';
import { loadVocabulary, toItems, itemLine } from './items.js';
import { diffItems, sinceBounds, changeHeadline } from './changes.js';
import { loadActivity, classifySilence } from './silence.js';
import { placePair, storedPlan, corridor, googleRoute, matchPolyline, evaluateRoute } from './routes.js';
import { makeCode, normalizeCode, chooseItems, freeze, staleBy, fingerprint, compareCard, renderCardSvg } from './cards.js';
import { groundedText } from './grounded.js';
import { explainFacts, factsTemplate, briefFacts } from './explain.js';
import { matchEntity, extractClaimsLocal, mapModelClaims, judgeClaim, findCopies, loadHeldTexts, headline, EXTRACT_SCHEMA, EXTRACT_SYSTEM } from './rumor.js';
import { fmtWhen } from './time.js';

const TTL_MS = 10000;
const KEY = /^[a-z0-9_.:-]{1,127}$/i;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const strip = ({ geometry, ...rest }) => rest;
// Lets one translation call cover a mix of objects and single fields: proxy(o, 'headline') reads/writes o.headline as .text
const proxy = (o, prop) => ({ get text() { return o[prop]; }, set text(v) { o[prop] = v; } });
const keyList = (v, name, max) => {
  if (!Array.isArray(v) || !v.length || v.length > max) fail(`${name} must list 1–${max} places.`);
  for (const k of v) if (typeof k !== 'string' || !KEY.test(k)) fail(`${name} contains an invalid place key.`);
  return [...new Set(v)];
};

export class PublicFeatures {
  constructor({ workspace, db, cfg, ai, now = Date.now }) {
    Object.assign(this, { ws: workspace, db, cfg, ai, now });
    this.cache = new Map();
    this.cardLimit = new Window(cfg.cards.perIpPerHour, 3600e3, now);
  }

  features() {
    const c = this.cfg;
    return {
      ai: { provider: this.ai.provider, connected: this.ai.external, public_content: this.ai.allowsUserContent, explain_mode: c.ai.explainMode },
      voice: c.live.enabled && !!this.ai.live && this.ai.allowsUserContent,
      screenshots: this.ai.allowsUserContent, routes: c.routes.provider, languages: c.languages,
      refresh_seconds: c.places.refreshSeconds, max_places: c.places.maxKeys, max_card_items: c.cards.maxItems
    };
  }

  // --- the shared current picture ---------------------------------------------------------------------------
  async settings(c, incident) {
    const s = await this.ws.settings(c, incident);
    return { ...s, silence_factor: s.silence_factor ?? this.cfg.silence.factor };
  }
  async current(key) {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < TTL_MS) return hit.value;
    const value = await this.db.transaction('read', async c => {
      const incident = await this.ws.incident(c, key, null);     // public incidents only
      const cutoff = await this.ws.cutoff(c), settings = await this.settings(c, incident), vocabulary = await loadVocabulary(c);
      const snapshot = await this.ws.snapshot(c, incident, cutoff, null);
      return { incident, cutoff, settings, vocabulary, snapshot, tz: settings.time_zone, nowMs: Date.parse(cutoff), items: toItems(snapshot, vocabulary, { tz: settings.time_zone }) };
    });
    if (this.cache.size >= 50) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: this.now(), value });
    return value;
  }
  lang(cur, lang) {
    const l = lang ?? cur.settings.default_language;
    if (!this.cfg.languages.includes(l)) fail(`Supported languages: ${this.cfg.languages.join(', ')}.`);
    return l;
  }
  // Translate fixed English lines. Source text is ours, so only the (budgeted) model call is at stake.
  async localize(objects, field, lang, ip) {
    if (lang === 'en' || !this.ai.external || !objects.length) return false;
    try {
      const out = await this.ai.json({ task: 'translate', feature: 'translate', ip,
        system: 'Translate each string into the target language. Keep every number, time, place name and proper noun exactly. Do not add, remove or soften anything. Return the same number of strings in the same order.',
        prompt: `Target language code: ${lang}\n${JSON.stringify(objects.map(o => o[field]))}`,
        schema: { type: 'object', additionalProperties: false, required: ['strings'], properties: { strings: { type: 'array', items: { type: 'string' } } } } });
      const strings = out.value.strings;
      if (!Array.isArray(strings) || strings.length !== objects.length || strings.some(s => typeof s !== 'string' || !s.trim())) return false;
      objects.forEach((o, i) => { o[`${field}_en`] = o[field]; o[field] = strings[i]; });
      return true;
    } catch { return false; }
  }

  // --- the public picture, and My places ---------------------------------------------------------------------
  async view(key) {
    const cur = await this.current(key);
    const counts = {};
    for (const i of cur.items) counts[i.state] = (counts[i.state] ?? 0) + 1;
    return {
      incident: { incident_key: key, name: cur.incident.name, hazard_type: cur.incident.hazard_type, data_mode: cur.incident.data_mode },
      now: cur.cutoff, time_zone: cur.tz, default_language: cur.settings.default_language, features: this.features(), counts,
      items: cur.items.map(strip), places: cur.snapshot.entities, truncated: cur.snapshot.truncated
    };
  }
  // --- whatChangedSince ---------------------------------------------------------------------------------------
  async changes(key, { since, places, lang } = {}, ip) {
    const cur = await this.current(key), language = this.lang(cur, lang);
    const b = sinceBounds({ sinceMs: Date.parse(since), nowMs: cur.nowMs, maxLookbackHours: this.cfg.changes.maxLookbackHours });
    if (b.error) fail(b.error);
    const before = await this.itemsAt(key, new Date(b.since).toISOString(), cur);
    const mine = places ? new Set(keyList(places, 'Places', this.cfg.places.maxKeys)) : null;
    const pick = list => (mine ? list.filter(i => mine.has(i.entity_key)) : list);
    const result = diffItems(pick(before), pick(cur.items), { tz: cur.tz, nowMs: cur.nowMs, numericMinPct: this.cfg.changes.numericMinPct });
    const out = { since: new Date(b.since).toISOString(), clamped: b.clamped, now: cur.cutoff, time_zone: cur.tz, ...result, headline: changeHeadline(result, { tz: cur.tz, sinceMs: b.since, nowMs: cur.nowMs }) };
    out.translated = await this.localize([proxy(out, 'headline'), ...out.changes.slice(0, 30)], 'text', language, ip);
    return out;
  }
  async itemsAt(key, cutoffIso, cur) {
    return this.db.transaction('read', async c => {
      const incident = await this.ws.incident(c, key, null);
      return toItems(await this.ws.snapshot(c, incident, cutoffIso, null), cur.vocabulary, { tz: cur.tz });
    });
  }

  // --- silenceCard -----------------------------------------------------------------------------------------------
  async silence(key, { lang } = {}, ip) {
    const cur = await this.current(key), language = this.lang(cur, lang);
    const activity = await this.db.transaction('read', c => loadActivity(c, { incidentId: cur.incident.incident_id, mode: modeOf(cur.incident), cutoff: cur.cutoff }));
    const contributable = new Set(cur.snapshot.channels.includes('public') ? cur.snapshot.submission_fields.map(f => `${f.entity_key}|${f.variable_key}`) : []);
    const r = classifySilence({ items: cur.items, activity, cutoffMs: cur.nowMs, tz: cur.tz, factor: cur.settings.silence_factor, defaultSeconds: this.cfg.silence.defaultSeconds, limit: this.cfg.silence.limit, contributable });
    const out = { now: cur.cutoff, time_zone: cur.tz, ...r };
    out.translated = await this.localize(out.silent, 'text', language, ip);
    return out;
  }

  // --- routeShelfLife --------------------------------------------------------------------------------------------
  routeOptions(cur) {
    const pick = type => cur.snapshot.entities.filter(e => e.entity_type === type).map(e => ({ entity_key: e.entity_key, name: e.name }));
    return { from: pick('evacuation_zone'), to: pick('shelter'), provider: this.cfg.routes.provider };
  }
  async route(key, { from, to, lat, lng, lang } = {}, ip) {
    const cur = await this.current(key), language = this.lang(cur, lang);
    if (!from || !to) return { now: cur.cutoff, options: this.routeOptions(cur) };
    if (!KEY.test(String(from)) || !KEY.test(String(to))) fail('Choose a start and a shelter from the lists.');
    const inc = cur.incident.incident_id;
    const route = await this.db.transaction('read', async c => {
      const pair = await placePair(c, inc, from, to);
      if (!pair) fail('Choose a start place and a shelter that are part of this incident.', 404);
      let r = null, fallback = null;
      if (this.cfg.routes.provider === 'google') {
        try {
          const origin = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) ? { lat: Number(lat), lng: Number(lng) } : { lat: pair.from.point.coordinates[1], lng: pair.from.point.coordinates[0] };
          const g = await googleRoute({ apiKey: this.cfg.routes.apiKey, from: origin, to: { lat: pair.to.point.coordinates[1], lng: pair.to.point.coordinates[0] } });
          r = await matchPolyline(c, inc, g.points, this.cfg.routes.matchMeters);
        } catch { fallback = 'The routing service was unavailable, so the roads near the straight line are shown instead.'; }
      }
      r ??= (await storedPlan(c, inc, pair.from.entity_id, pair.to.entity_id)) ?? await corridor(c, inc, from, to);
      return { ...r, from: pair.from.name, to: pair.to.name, fallback };
    });
    const ev = evaluateRoute({ route, items: cur.items, tz: cur.tz, nowMs: cur.nowMs });
    const destination = cur.items.filter(i => i.entity_key === to && ['fresh', 'stale'].includes(i.state)).map(i => itemLine(i, cur.tz, cur.nowMs));
    const out = { now: cur.cutoff, time_zone: cur.tz, from: route.from, to: route.to, fallback: route.fallback, ...ev, destination: destination.map(text => ({ text })) };
    const lines = out.lines.map(text => ({ text }));
    const done = await this.localize([...lines, ...out.destination], 'text', language, ip);
    if (done) { out.lines = lines.map(l => l.text); }
    out.translated = done;
    return out;
  }

  // --- selfExpiringForward ------------------------------------------------------------------------------------------
  baseUrl(origin) { return (this.cfg.baseUrl || origin || '').replace(/\/$/, ''); }
  async createCard(key, input, ip, origin) {
    this.cardLimit.take(ip);
    const cur = await this.current(key), language = this.lang(cur, input?.language);
    const entityKeys = keyList(input?.entity_keys, 'Places', this.cfg.cards.maxItems * 2);
    const chosen = chooseItems(cur.items, { entityKeys, max: this.cfg.cards.maxItems });
    if (!chosen.length) fail('None of those places has a report to put on a card.');
    const asOfMs = Math.floor(cur.nowMs / 60000) * 60000, frozen = chosen.map(freeze);
    const stale = staleBy(frozen, asOfMs, this.cfg.cards.roundMinutes);
    let code;
    await this.db.transaction('public', async c => {
      for (let tries = 0; tries < 6; tries++) {
        code = makeCode();
        const r = await c.query(`INSERT INTO workspace.share_cards(code, incident_id, as_of, stale_by, language, items, fingerprint)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING RETURNING card_id`,
        [code, cur.incident.incident_id, new Date(asOfMs).toISOString(), stale === null ? null : new Date(stale).toISOString(), language, JSON.stringify(frozen), fingerprint(frozen)]);
        if (r.rowCount) return;
      }
      fail('Could not create a card. Try again.', 503);
    });
    const base = this.baseUrl(origin);
    return { code, url: `${base}/c/${code}`, image_url: `${base}/api/cards/${code}/image.svg`, as_of: new Date(asOfMs).toISOString(), stale_by: stale === null ? null : new Date(stale).toISOString(), time_zone: cur.tz, language, items: frozen.map(i => ({ name: i.name, variable_name: i.variable_name, value: i.value, state: i.state })) };
  }
  async loadCard(code) {
    const c = normalizeCode(code);
    if (!c) return null;
    const row = await this.db.transaction('read', async cx => (await cx.query(`SELECT s.code, s.as_of, s.stale_by, s.language, s.items, i.incident_key, i.name AS incident_name
      FROM workspace.share_cards s JOIN core.incidents i USING(incident_id) WHERE s.code=$1 AND i.visibility='public'`, [c])).rows[0]);
    return row ? JSON.parse(JSON.stringify(row)) : null;
  }
  async card(code, { lang } = {}, ip) {
    const card = await this.loadCard(code);
    if (!card) fail('Card not found.', 404);
    const cur = await this.current(card.incident_key), language = this.lang(cur, lang ?? card.language);
    const status = compareCard(card, cur.items, { tz: cur.tz, nowMs: cur.nowMs });
    status.translated = await this.localize([proxy(status, 'headline'), ...status.changed], 'text', language, ip);
    return { code: card.code, incident: { incident_key: card.incident_key, name: card.incident_name }, time_zone: cur.tz, now: cur.cutoff, as_of: card.as_of, stale_by: card.stale_by, items: card.items, status };
  }
  async cardSvg(code, origin) {
    const card = await this.loadCard(code);
    if (!card) fail('Card not found.', 404);
    const cur = await this.current(card.incident_key);
    return renderCardSvg(card, { incidentName: card.incident_name, tz: cur.tz, url: `${this.baseUrl(origin)}/c/${card.code}` });
  }

  // --- explainWhy / briefMe ------------------------------------------------------------------------------------------
  async explain(key, input, ip) {
    const cur = await this.current(key), language = this.lang(cur, input?.lang);
    const entity = str(input?.entity_key, 'Place', 127), variable = str(input?.variable_key, 'Property', 127), scope = str(input?.scope_key, 'Scope', 256, true);
    const item = cur.items.find(i => i.entity_key === entity && i.variable_key === variable && i.scope_key === scope);
    if (!item) fail('That item is not part of this incident.', 404);
    const facts = explainFacts({ item, evidence: cur.snapshot.evidence, vocabulary: cur.vocabulary, tz: cur.tz, nowMs: cur.nowMs });
    const g = await groundedText({ ai: this.ai, cfg: this.cfg, ip, feature: 'explain', task: 'explain', facts, template: factsTemplate(facts), lang: language,
      ask: `Explain to a member of the public why the information about "${item.name}" (${item.variable_name}) is presented the way it is.` });
    return { item: strip(item), time_zone: cur.tz, ...g };
  }
  async brief(key, input, ip) {
    const cur = await this.current(key), language = this.lang(cur, input?.lang);
    const places = keyList(input?.places, 'Places', this.cfg.places.maxKeys);
    let changes = [], sinceMs = null;
    if (input?.since) {
      const ch = await this.changes(key, { since: input.since, places, lang: 'en' }, ip);
      changes = ch.changes; sinceMs = Date.parse(ch.since);
    }
    const sil = await this.silence(key, { lang: 'en' }, ip);
    const facts = briefFacts({ items: cur.items, changes, silent: sil.silent, places, tz: cur.tz, nowMs: cur.nowMs, sinceMs });
    const g = await groundedText({ ai: this.ai, cfg: this.cfg, ip, feature: 'brief', task: 'brief', facts, template: factsTemplate(facts), lang: language,
      ask: 'Write a short briefing for someone who follows these places: what changed, what is out of date, and what nobody has reported. Lead with what changed.' });
    return { time_zone: cur.tz, now: cur.cutoff, ...g };
  }

  // --- rumorCheck -------------------------------------------------------------------------------------------------------
  async rumorCheck(key, input, ip) {
    const cur = await this.current(key), language = this.lang(cur, input?.lang);
    const text = typeof input?.text === 'string' ? input.text.trim().slice(0, this.cfg.ai.limits.maxInputChars) : '';
    const image = input?.image ?? null;
    if (!text && !image && !input?.card_code) fail('Paste the message text, or add a screenshot.');
    if (image && (!IMAGE_TYPES.has(image.mime) || typeof image.data !== 'string' || image.data.length > 4_000_000)) fail('Use a PNG, JPEG or WebP screenshot under 3 MB.');

    const own = async code => {
      const card = code && await this.loadCard(code);
      if (!card || card.incident_key !== key) return null;
      const status = compareCard(card, cur.items, { tz: cur.tz, nowMs: cur.nowMs });
      const translated = await this.localize([proxy(status, 'headline'), ...status.changed], 'text', language, ip);
      return { own_card: { code: card.code, ...status }, claims: [], copies: [], headline: status.headline, extraction: 'card', translated, note: 'This is a card we made. The comparison is with our records now.' };
    };
    // A code read on the device (QR) or typed in the text identifies our own card without any model.
    let found = await own(normalizeCode(input?.card_code) ?? normalizeCode(text));
    if (found) return found;
    if (image && !this.ai.allowsUserContent) fail('Reading screenshots needs the AI service, which is not enabled for public content here. Paste the text of the message instead.', 422);

    const entities = cur.snapshot.entities;
    const tracked = new Set(cur.items.map(i => `${i.entity_key}|${i.variable_key}`));
    let claims = [], extraction = 'rules', transcript = text;
    const local = text ? extractClaimsLocal(text, { entities, tracked }) : [];
    const asciiOnly = text && !/[^\x00-\x7F‘’“”–—…]/.test(text);
    if (image || (this.ai.allowsUserContent && (!asciiOnly || !local.length))) {
      try {
        const names = entities.slice(0, 120).map(e => e.name).join('; ');
        const out = await this.ai.json({ task: 'extract', feature: 'rumor', ip, system: EXTRACT_SYSTEM, schema: EXTRACT_SCHEMA, image: image ?? undefined,
          prompt: `Places we track (use these names when the message refers to one of them): ${names}\n\n${image ? 'Read the attached screenshot.' : `<message>\n${text}\n</message>`}` });
        found = await own(normalizeCode(out.value.card_code) ?? normalizeCode(out.value.transcript));
        if (found) return found;
        claims = mapModelClaims(out.value.claims, { entities, vocabulary: cur.vocabulary, tracked }); extraction = 'ai';
        transcript = out.value.transcript || text;
      } catch (e) {
        if (image) throw e;
        claims = local;
      }
    } else claims = local;

    const results = claims.map(cl => {
      if (cl.unmapped) return { quote: cl.quote, verdict: 'not_understood', explanation: cl.unmapped, name: null, said_time: null };
      const item = cur.items.find(i => i.entity_key === cl.entity_key && i.variable_key === cl.variable_key && ['fresh', 'stale', 'no_rule', 'unconfirmed', 'no_report', 'unknown_time'].includes(i.state));
      const history = cur.snapshot.evidence.filter(e => e.entity_key === cl.entity_key && e.variable_key === cl.variable_key)
        .map(e => ({ value: e.value_text ?? e.value_num, observed_end: e.observed_end, review_state: e.review_state })).filter(h => h.observed_end);
      return judgeClaim(cl, { item, history, tz: cur.tz, nowMs: cur.nowMs });
    });
    const held = transcript ? await this.db.transaction('read', c => loadHeldTexts(c, { incidentId: cur.incident.incident_id, mode: modeOf(cur.incident), cutoff: cur.cutoff })) : [];
    const copies = transcript ? findCopies(transcript, held) : [];
    for (const m of copies) m.observed_end_text = m.observed_end ? fmtWhen(Date.parse(m.observed_end), cur.tz, cur.nowMs) : null;
    const out = { own_card: null, extraction, claims: results, copies, headline: headline(results, copies), translated: false,
      note: 'We compare the message with our reports. We do not say whether anyone is lying, and a match is not a guarantee.' };
    out.translated = await this.localize([proxy(out, 'headline'), ...out.claims.map(c => proxy(c, 'explanation'))], 'text', language, ip);
    return out;
  }

  // --- tools shared by text Ask and the voice bridge: read-only, fixed English sentences ---------------------------------
  async askTool(key, name, args = {}) {
    const cur = await this.current(key), find = q => matchEntity(String(q ?? ''), cur.snapshot.entities);
    const lines = list => ({ found: list.length > 0, lines: list.slice(0, 8) });
    switch (name) {
      case 'get_status': {
        const e = find(args.place);
        if (!e) return { found: false, lines: [`No place we track matches "${String(args.place ?? '').slice(0, 60)}".`] };
        const items = cur.items.filter(i => i.entity_key === e.entity_key);
        return lines(items.length ? items.map(i => itemLine(i, cur.tz, cur.nowMs)) : [`${e.name}: we hold no reports.`]);
      }
      case 'list_attention': {
        const order = { stale: 0, unconfirmed: 1, unknown_time: 2 };
        const risky = cur.items.filter(i => i.conflict || order[i.state] !== undefined || (i.state === 'fresh' && /block|clos|order|warning|full/i.test(String(i.value))));
        return lines(risky.map(i => itemLine(i, cur.tz, cur.nowMs)));
      }
      case 'what_changed': {
        const hours = Math.min(this.cfg.changes.maxLookbackHours, Math.max(1, Number(args.hours) || 3));
        const before = await this.itemsAt(key, new Date(cur.nowMs - hours * 3600e3).toISOString(), cur);
        const r = diffItems(before, cur.items, { tz: cur.tz, nowMs: cur.nowMs, numericMinPct: this.cfg.changes.numericMinPct });
        return { found: true, lines: [changeHeadline(r, { tz: cur.tz, sinceMs: cur.nowMs - hours * 3600e3, nowMs: cur.nowMs }), ...r.changes.slice(0, 7).map(c => c.text)] };
      }
      case 'silence': {
        const s = await this.silence(key, { lang: 'en' }, null);
        const e = args.place ? find(args.place) : null;
        const list = e ? s.silent.filter(x => x.entity_key === e.entity_key) : s.silent;
        return lines(list.length ? list.map(x => x.text) : [e ? `${e.name}: nothing unusual about its silence.` : 'No place is unusually silent right now.']);
      }
      case 'list_places': {
        const kinds = { shelter: i => i.entity_type === 'shelter', road: i => i.entity_type === 'road', zone: i => i.entity_type === 'evacuation_zone',
                        river: i => i.entity_type === 'station' || ['gauge_height', 'river_trend'].includes(i.variable_key) };
        const kind = kinds[args.kind];
        if (!kind) return { found: false, lines: ['Ask about shelters, roads, rivers or evacuation zones.'] };
        const items = cur.items.filter(kind);
        const noun = { shelter: 'shelters', road: 'roads', river: 'river gauges', zone: 'evacuation zones' }[args.kind];
        return lines(items.length ? items.map(i => itemLine(i, cur.tz, cur.nowMs)) : [`We track no ${noun} for this incident.`]);
      }
      case 'compare_reports': {
        const e = args.place ? find(args.place) : null;
        if (args.place && !e) return { found: false, lines: [`No place we track matches "${String(args.place).slice(0, 60)}".`] };
        const items = cur.items.filter(i => i.conflict && (!e || i.entity_key === e.entity_key));
        if (!items.length) return { found: true, lines: [`${e ? `${e.name}: we` : 'We'} hold no reports that disagree right now. That says nothing about whether the reports we hold are right.`] };
        return lines(items.map(i => {
          const said = i.conflict.values.map(v => `${v.value} (${v.source ?? 'a source'}, ${v.observed_end ? fmtWhen(Date.parse(v.observed_end), cur.tz, cur.nowMs) : 'time unknown'}${v.review_state && v.review_state !== 'accepted' ? ', not yet reviewed' : ''})`).join(' versus ');
          const why = i.conflict.kind === 'possible_state_change' ? 'The values differ, but they may simply be from different moments.' : 'Reports covering the same period disagree.';
          return `${i.name}: ${i.variable_name} is reported differently: ${said}. ${why}`;
        }));
      }
      case 'route_status': {
        const a = find(args.from_place), b = find(args.to_place);
        if (!a || !b) return { found: false, lines: ['Name both a starting place and a shelter that we track.'] };
        const r = await this.route(key, { from: a.entity_key, to: b.entity_key, lang: 'en' }, null);
        return { found: true, lines: [`${r.from} to ${r.to}.`, ...r.lines, r.note] };
      }
      default: return { found: false, lines: ['Unknown question type.'] };
    }
  }
}
