// Turns the hidden truth into what each KIND of source would actually publish: late, partial, sometimes wrong,
// sometimes copied. Six source types cover structured/unstructured and official/unofficial:
//   official        structured, official   scheduled headline readings + event-driven status changes + re-affirmations
//   facility        structured, operator   shelter capacity/status, irregular
//   sitrep_fields   structured, official   periodic situation report numbers (ICS-209-style, bulletin-style ...)
//   sitrep_narrative unstructured, official the same report's free-text remarks, claims EXTRACTED from text (needs review)
//   citizen         structured, unofficial public form: noisy, bursty after changes (needs review)
//   news            unstructured, unofficial copies of official facts, eyewitness posts, rumours (needs review)
import { makeRng } from './rng.js';
import { MIN, HOUR, VOCAB } from './kit.js';

export const SOURCE_DEFS = {
  official:         { org: 'official',  title: 'official',          update_mode: 'scheduled',    requires_review: false, unstructured: false },
  facility:         { org: 'facility',  title: 'facility',          update_mode: 'event_driven', requires_review: false, unstructured: false },
  sitrep_fields:    { org: 'sitrep',    title: 'sitrep_fields',     update_mode: 'scheduled',    requires_review: false, unstructured: false },
  sitrep_narrative: { org: 'sitrep',    title: 'sitrep_narrative',  update_mode: 'scheduled',    requires_review: true,  unstructured: true },
  citizen:          { org: 'community', title: 'citizen',           update_mode: 'manual',       requires_review: true,  unstructured: false },
  news:             { org: 'media',     title: 'news',              update_mode: 'event_driven', requires_review: true,  unstructured: true }
};
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const iso = ms => new Date(ms).toISOString();
const hhmm = ms => `${iso(ms).slice(11, 16)} UTC`;

export function phrase(w, c) {
  const name = w.byKey.get(c.entity)?.name ?? c.entity, v = c.value;
  switch (c.variable) {
    case 'accessibility': return { open: `${name} is open`, restricted: `${name} is restricted to emergency traffic`, blocked: `${name} is closed` }[v];
    case 'evacuation_status': return { none: `${name} is not under an evacuation order`, warning: `${name} is under an evacuation warning`, order: `${name} is under a mandatory evacuation order`, lifted: `the evacuation for ${name} has been lifted` }[v];
    case 'operational_status': return { open: `${name} is open`, closed: `${name} is not yet open`, full_intake_paused: `${name} is full and not accepting more people` }[v];
    case 'capacity_remaining': return `${name} reports about ${v} spaces remaining`;
    case 'fire_area_acres': return `${name} has burned about ${Number(v).toLocaleString('en-US')} acres`;
    case 'containment_percent': return `${name} is ${v}% contained`;
    case 'tsunami_warning_level': return { none: `no tsunami warning is in effect for ${name}`, advisory: `a tsunami advisory is in effect for ${name}`, warning: `a tsunami warning is in effect for ${name}`, major_warning: `a major tsunami warning is in effect for ${name}`, cancelled: `the tsunami warning for ${name} has been cancelled` }[v];
    case 'wave_height_m': return `${name} recorded a wave height of ${Number(v).toFixed(1)} m`;
    case 'gauge_height': return `the water level at ${name} is ${Number(v).toFixed(2)} m`;
    case 'river_trend': return `the river at ${name} is ${v}`;
    case 'flood_warning_level': return { none: `there is no flood warning at ${name}`, watch: `a flood watch is in effect at ${name}`, warning: `a flood warning is in effect at ${name}`, severe: `severe flood level has been reached at ${name}`, cleared: `the flood warning at ${name} has been cleared` }[v];
    default: return `${name}: ${c.variable} is ${v}`;
  }
}

function wrongValue(r, variable, v) {
  if (VOCAB[variable]) return r.pick(VOCAB[variable].filter(x => x !== v));
  switch (variable) {
    case 'capacity_remaining': return Math.max(0, v + r.pick([-1, 1]) * r.int(25, 80));
    case 'fire_area_acres': return Math.max(10, Math.round(v * r.range(0.5, 1.6) / 10) * 10);
    case 'containment_percent': return Math.min(100, Math.max(0, v + r.pick([-1, 1]) * 5 * r.int(2, 5)));
    case 'wave_height_m': return v === 0 ? Math.round(r.range(0.5, 2) * 10) / 10 : Math.round(v * r.range(0.5, 1.8) * 10) / 10;
    case 'gauge_height': return Math.round((v + r.pick([-1, 1]) * r.range(0.3, 1.2)) * 100) / 100;
    default: return v;
  }
}

export function generateReports(w, p, seed) {
  const reports = [], counts = {}, tm = w.profile.timing;
  const R = label => makeRng(seed, `sources/${label}`);
  const outage = (source, emit) => (p.outages ?? []).some(o => o.source === source && emit >= w.t0 + o.from_frac * (w.tEnd - w.t0) && emit < w.t0 + o.to_frac * (w.tEnd - w.t0));
  const C = (entity, variable, value, obsEnd, obsStart = obsEnd, quality = 'exact', passage = null) =>
    ({ entity, variable, value, obsStart: Math.min(obsStart, obsEnd), obsEnd, quality, passage });
  const truth = (c, ms) => w.valueAt(c.entity, c.variable, ms);

  function mk(source, { emit, claims, payload = {}, issued = null, origin = null, declared = null, copyOf = null, kind = 'state', supersedes = null }) {
    emit = Math.round(emit);
    if (emit < w.t0 || emit > w.tEnd || outage(source, emit) || !claims.length || claims.some(c => c.value === undefined)) return null;
    for (const c of claims) { c.obsEnd = Math.min(c.obsEnd, emit - 1000); c.obsStart = Math.min(c.obsStart, c.obsEnd); }
    counts[source] = (counts[source] ?? 0) + 1;
    const key = `${source.replaceAll('_', '-')}-${String(counts[source]).padStart(4, '0')}`;
    const originKey = origin === true ? `${w.runKey}:${key}` : origin || null;
    const rep = { source, key, emit, issued, kind, payload, claims, originKey, originVerified: Boolean(origin), declared, copyOf, supersedes };
    reports.push(rep);
    return rep;
  }

  // ---- official feed ---------------------------------------------------------------------------------------
  {
    const r = R('official'), every = tm.headlineEveryMin * MIN;
    if (w.headline.length) for (let t = w.t0 + r.range(0.1, 1) * every; t <= w.tEnd; t += every * r.range(0.85, 1.15)) {
      const obs = t - Math.max(2 * MIN, r.lognormal(tm.headlineLagMin * MIN, 0.4));
      mk('official', {
        emit: t, origin: true, payload: { feed: 'incident-status', as_of: iso(obs), extent: w.extentAt ? w.extentAt(obs) : undefined },
        claims: w.headline.map(h => C(h.entity, h.variable, w.valueAt(h.entity, h.variable, obs), obs))
      });
    }
    for (const s of w.statuses) {
      if (!r.chance(p.structured_density * s.coverage)) continue;
      const events = [{ at: w.t0 + r.range(0, 40) * MIN, plain: true }, ...w.changes(s.entity, s.variable).map(c => ({ at: c.at }))];
      for (let t = w.t0 + r.range(1, 3) * HOUR; t < w.tEnd; t += tm.reaffirmHours * HOUR * r.range(0.7, 1.3)) events.push({ at: t, plain: true });
      events.sort((x, y) => x.at - y.at);
      let last;
      for (const ev of events) {
        const obs = ev.at + (ev.plain ? 0 : r.range(0, 10) * MIN), emit = obs + r.lognormal(s.med * MIN, 0.6);
        let value = w.valueAt(s.entity, s.variable, obs);
        if (last !== undefined && r.chance(p.err_stale)) value = last; // feed lagging: repeats the previous state
        last = value;
        mk('official', { emit, origin: true, claims: [C(s.entity, s.variable, value, obs)] });
      }
    }
  }

  // ---- facility operators ----------------------------------------------------------------------------------
  {
    const r = R('facility');
    for (const key of w.shelters) {
      if (!r.chance(0.4 + 0.6 * p.structured_density)) continue;
      let last;
      for (let t = w.t0 + r.range(0, 60) * MIN; t < w.tEnd; t += r.range(30, 90) * MIN) {
        const obs = t - r.range(0, 8) * MIN;
        let cap = w.valueAt(key, 'capacity_remaining', obs), st = w.valueAt(key, 'operational_status', obs);
        if (last && r.chance(p.err_stale)) { cap = last.cap; st = last.st; }
        last = { cap, st };
        mk('facility', { emit: t, origin: true, claims: [C(key, 'capacity_remaining', cap, obs), C(key, 'operational_status', st, obs)] });
      }
    }
  }

  // ---- situation reports: numbers (structured) and remarks (free text) -------------------------------------
  {
    const r = R('sitrep'), sr = tm.sitrep, pool = [...w.statuses.map(s => ({ entity: s.entity, variable: s.variable })), ...w.shelters.map(e => ({ entity: e, variable: 'operational_status' }))];
    let prevFields = null, prevNarr = null, n = 0;
    for (let t = w.t0 + r.range(...sr.firstH) * HOUR; t <= w.tEnd; t += sr.intervalH * HOUR * r.range(0.9, 1.1)) {
      n++;
      const asOf = Math.max(w.t0, t - r.range(...sr.lagH) * HOUR);
      const fields = mk('sitrep_fields', {
        emit: t, issued: t, origin: true, supersedes: prevFields,
        payload: { form: sr.form, report_number: n, as_of: iso(asOf) },
        claims: w.headline.map(h => C(h.entity, h.variable, w.valueAt(h.entity, h.variable, asOf), asOf))
      });
      if (fields) prevFields = fields.key;
      const m = Math.min(pool.length, Math.round(10 * p.unstructured_density));
      if (m > 0) {
        const claims = r.shuffle(pool).slice(0, m).map(a => { const c = C(a.entity, a.variable, w.valueAt(a.entity, a.variable, asOf), asOf); c.passage = `${cap(phrase(w, c))}.`; return c; });
        const text = `${sr.form} report ${n}. Situation as of ${hhmm(asOf)}: ${claims.map(c => c.passage).join(' ')} ${w.profile.projection()}`;
        const narr = mk('sitrep_narrative', {
          emit: t, issued: t, origin: fields?.originKey ?? true, kind: 'document', supersedes: prevNarr,
          payload: { form: sr.form, report_number: n, as_of: iso(asOf), text, method: 'simulated_extraction' }, claims
        });
        if (narr) prevNarr = narr.key;
      }
    }
  }

  // ---- unofficial: status changes people can witness -------------------------------------------------------
  const statusAssets = [...w.statuses.map(s => ({ entity: s.entity, variable: s.variable })), ...w.shelters.map(e => ({ entity: e, variable: 'operational_status' }))].filter(a => VOCAB[a.variable]);
  const cands = statusAssets.flatMap(a => w.changes(a.entity, a.variable).map(c => ({ ...a, at: c.at })));
  const span = w.tEnd - w.t0;
  {
    const r = R('citizen');
    for (let i = 0; i < p.citizen_reports; i++) {
      const ev = cands.length ? r.pick(cands) : { ...r.pick(statusAssets), at: w.t0 + r.range(0.1, 0.9) * span };
      const emit = ev.at + r.range(5, 90) * MIN, obs = emit - r.range(0, 25) * MIN;
      const probe = C(ev.entity, ev.variable, w.valueAt(ev.entity, ev.variable, obs), obs);
      const claim = r.chance(p.err_citizen) ? C(ev.entity, ev.variable, wrongValue(r, ev.variable, probe.value), obs) : probe;
      mk('citizen', { emit, claims: [claim], payload: { note: r.pick([`I saw that ${phrase(w, claim)}.`, `Just drove past: ${phrase(w, claim)}.`, `${cap(phrase(w, claim))}, I am here now.`]), channel: 'public_form', location_confirmed: r.chance(0.7) } });
    }
  }
  {
    const r = R('news'), platforms = ['news', 'social', 'forum', 'messaging-group'];
    const style = (platform, sentence) => ({
      news: `${cap(sentence)}, authorities said.`,
      social: `${r.pick(['Reportedly, ', 'Hearing that ', 'Unconfirmed: ', 'Just heard '])}${sentence}.`,
      forum: `Does anyone know if ${sentence}?`,
      'messaging-group': `FWD: ${cap(sentence)}. Please share.`
    })[platform];
    const sources = reports.filter(x => ['official', 'facility', 'sitrep_fields'].includes(x.source));
    const count = Math.round(120 * p.unstructured_density);
    for (let i = 0; i < count; i++) {
      const roll = r.next(), platform = r.pick(platforms);
      if (roll < 0.45 && sources.length) {            // a copy of an official fact: same observation, later, no new evidence
        const orig = r.pick(sources), c0 = orig.claims[0], emit = orig.emit + r.lognormal(60 * MIN, 0.7);
        const claim = C(c0.entity, c0.variable, c0.value, c0.obsEnd, c0.obsEnd - 30 * MIN, 'inferred');
        mk('news', { emit, claims: [claim], declared: orig.originKey, copyOf: orig.key, payload: { platform, text: style(platform, phrase(w, claim)), forwarded: platform === 'messaging-group' || r.chance(0.4), copy_of: orig.key } });
      } else if (roll < 0.8 && cands.length) {         // an eyewitness: vague time window, real error rate
        const ev = r.pick(cands), emit = ev.at + r.range(10, 180) * MIN;
        const obsEnd = emit - r.range(0.1, 0.5) * HOUR, obsStart = Math.min(obsEnd - 0.1 * HOUR, emit - r.range(1, 3) * HOUR);
        const mid = (obsStart + obsEnd) / 2, tv = w.valueAt(ev.entity, ev.variable, mid);
        const claim = C(ev.entity, ev.variable, r.chance(p.err_social) ? wrongValue(r, ev.variable, tv) : tv, obsEnd, obsStart, 'interval');
        mk('news', { emit, claims: [claim], payload: { platform, text: style(platform, phrase(w, claim)), eyewitness: true } });
      } else if (statusAssets.length) {                // a rumour: wrong, hedged, no source
        const a = r.pick(statusAssets), emit = w.t0 + (0.05 + 0.95 * r.next()) * span;
        const tv = w.valueAt(a.entity, a.variable, emit - HOUR), claim = C(a.entity, a.variable, wrongValue(r, a.variable, tv), emit - 0.2 * HOUR, emit - 2 * HOUR, 'inferred');
        mk('news', { emit, claims: [claim], payload: { platform, text: `Unconfirmed: ${phrase(w, claim)}.`, rumour: true } });
      }
    }
  }

  return reports.sort((a, b) => a.emit - b.emit || a.key.localeCompare(b.key));
}
