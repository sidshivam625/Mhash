// Writes a generated run into PostgreSQL through the normal evidence contracts: raw records, claims, origins,
// links, reviews. Everything is data_mode = synthetic. The hidden truth goes to sim.* only.
// Dev-profile databases only, owner connection, one transaction (a failure leaves nothing behind).
import { createHash } from 'node:crypto';
import { makeRng } from './rng.js';
import { SOURCE_DEFS } from './sources.js';
import { MIN } from './kit.js';

const iso = ms => new Date(ms).toISOString();
const sha = text => createHash('sha256').update(text).digest('hex');
const TOL = { capacity_remaining: v => Math.max(15, v * 0.1), fire_area_acres: v => v * 0.15 + 10, containment_percent: () => 10, wave_height_m: () => 0.5, gauge_height: () => 0.3 };
const matches = (variable, a, b) => (TOL[variable] ? Math.abs(a - b) <= TOL[variable](b) : a === b);

export async function loadRun(client, { w, reports, params, scenario, preset, seed }) {
  const profile = w.profile, runKey = w.runKey;
  const q = async (sql, args = []) => (await client.query(sql, args)).rows;
  const one = async (sql, args = []) => (await q(sql, args))[0];

  const dbProfile = (await one("SELECT value FROM ops.meta WHERE key='db_profile'")).value;
  if (dbProfile !== 'dev') throw new Error(`Refusing to load simulated data into a '${dbProfile}' database.`);
  if (await one('SELECT 1 FROM core.incidents WHERE incident_key=$1', [runKey])) throw new Error(`Run ${runKey} already exists. Evidence is append-only: use another --seed or --tag.`);
  const variables = new Map((await q('SELECT variable_key, canonical_unit, value_kind FROM ref.variables')).map(v => [v.variable_key, v]));
  for (const v of new Set(w.inventory.map(i => i.variable))) if (!variables.has(v)) throw new Error(`Variable ${v} is not registered. Run the migrations (0092).`);

  await client.query('BEGIN');
  try {
    // actors and organizations (shared across runs of a hazard)
    for (const [key, kind, role, name] of [['sim-loader', 'system', 'admin', 'Simulator loader'], ['sim-reviewer', 'human', 'reviewer', 'Simulated reviewer']])
      await q('INSERT INTO ops.actors(actor_key,kind,role_key,display_name) VALUES($1,$2,$3,$4) ON CONFLICT (actor_key) DO NOTHING', [key, kind, role, name]);
    const loaderId = (await one("SELECT actor_id FROM ops.actors WHERE actor_key='sim-loader'")).actor_id;
    const reviewerId = (await one("SELECT actor_id FROM ops.actors WHERE actor_key='sim-reviewer'")).actor_id;
    const orgId = {};
    for (const [role, [key, name]] of Object.entries(profile.orgs)) {
      await q("INSERT INTO core.organizations(org_key,name,kind,authority_class,notes) VALUES($1,$2,'synthetic','synthetic','Simulated organization') ON CONFLICT (org_key) DO NOTHING", [key, name]);
      orgId[role] = (await one('SELECT org_id FROM core.organizations WHERE org_key=$1', [key])).org_id;
    }

    const incident = await one(`INSERT INTO core.incidents(incident_key,name,hazard_type,status,data_mode,visibility,started_at,description)
      VALUES($1,$2,$3,'active','synthetic','public',$4,$5) RETURNING incident_id`,
      [runKey, `${profile.incident.name} (simulated: ${preset})`, profile.hazard_type, iso(w.t0),
        `${profile.incident.description} Region: ${profile.region}. Scenario ${preset}, seed ${seed}. Not real events.`]);

    // times are shown in the zone the incident is set in (card, change and silence text all use it)
    if ((await one("SELECT to_regclass('workspace.incident_settings') AS t")).t) {
      await q('INSERT INTO workspace.incident_settings(incident_id,time_zone) VALUES($1,$2) ON CONFLICT DO NOTHING', [incident.incident_id, profile.time_zone]);
    }

    const entityId = new Map();
    for (const e of w.entities) {
      const row = await one(`INSERT INTO core.entities(entity_key,entity_type,name,data_mode,geom,geometry_basis,attributes)
        VALUES($1,$2,$3,'synthetic',ST_SetSRID(ST_GeomFromGeoJSON($4),4326),'simulated_asset',$5) RETURNING entity_id`,
        [e.key, e.type, e.name, JSON.stringify(e.geometry), e.attrs]);
      entityId.set(e.key, row.entity_id);
      await q('INSERT INTO core.entity_incidents(entity_id,incident_id) VALUES($1,$2)', [row.entity_id, incident.incident_id]);
    }

    // inventory = the DEFINED denominator, independent of how much data any source supplies
    const inv = await one(`INSERT INTO analysis.coverage_inventories(inventory_key,incident_id,layer,description)
      VALUES($1,$2,'operational',$3) RETURNING inventory_id`, [`${runKey}-coverage`, incident.incident_id, 'Simulated assets and tracked properties']);
    for (const i of w.inventory) await q('INSERT INTO analysis.inventory_members(inventory_id,entity_id,variable_key) VALUES($1,$2,$3)', [inv.inventory_id, entityId.get(i.entity), i.variable]);

    // datasets, one per source type per run
    const datasetId = {};
    for (const [source, def] of Object.entries(SOURCE_DEFS)) {
      const row = await one(`INSERT INTO core.datasets(dataset_key,title,publisher_org_id,data_mode,update_mode,requires_review,timestamp_semantics,geographic_scope)
        VALUES($1,$2,$3,'synthetic',$4,$5,$6,$7) RETURNING dataset_id`,
        [`${runKey}-${source.replaceAll('_', '-')}`, `${profile.titles[def.title]} (${runKey})`, orgId[def.org], def.update_mode, def.requires_review,
          'Observed time per claim (exact, interval or inferred); received = scenario clock; simulated', profile.region]);
      datasetId[source] = row.dataset_id;
    }

    // let the application accept submissions for this incident, if the workspace module and channel datasets exist
    let channels = 0;
    if ((await one("SELECT to_regclass('workspace.incident_channels') AS t")).t) {
      for (const ch of ['public', 'responder', 'import']) {
        const d = await one('SELECT dataset_id FROM core.datasets WHERE dataset_key=$1', [`workspace-${ch}`]);
        if (d) { await q('INSERT INTO workspace.incident_channels(incident_id,channel,dataset_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [incident.incident_id, ch, d.dataset_id]); channels++; }
      }
    }

    // records + claims (+ origins), in the order they arrived
    const originId = new Map();
    for (const rep of reports) {
      const def = SOURCE_DEFS[rep.source];
      const start = Math.min(...rep.claims.map(c => c.obsStart)), end = Math.max(...rep.claims.map(c => c.obsEnd));
      const quality = rep.claims.some(c => c.quality === 'inferred') ? 'inferred' : rep.claims.some(c => c.quality === 'interval') ? 'interval' : 'exact';
      const payload = { ...rep.payload, simulated: true, source_type: rep.source };
      const rec = await one(`INSERT INTO core.records(dataset_id,entity_id,logical_record_key,version_key,record_kind,data_mode,observed_start,observed_end,
          observed_time_quality,issued_at,scenario_received_at,payload,content_sha256,normalization_version,submitted_by)
        VALUES($1,$2,$3,'v1',$4,'synthetic',$5,$6,$7,$8,$9,$10,$11,'sim-v1',$12) RETURNING record_id`,
        [datasetId[rep.source], entityId.get(rep.claims[0].entity), rep.key, rep.kind, iso(start), iso(end), quality, rep.issued ? iso(rep.issued) : null, iso(rep.emit),
          payload, sha(JSON.stringify([rep.key, payload, rep.claims])), loaderId]);
      rep.recordId = rec.record_id;
      if (rep.originKey && rep.originVerified && !originId.has(rep.originKey)) {
        await q("INSERT INTO analysis.origins(origin_key,description,verified,verification_method,verified_by) VALUES($1,'Simulated upstream observation',true,'simulator:known_source',$2) ON CONFLICT (origin_key) DO NOTHING", [rep.originKey, loaderId]);
        originId.set(rep.originKey, (await one('SELECT origin_id FROM analysis.origins WHERE origin_key=$1', [rep.originKey])).origin_id);
      }
      rep.claimIds = [];
      for (const c of rep.claims) {
        const v = variables.get(c.variable), numeric = v.value_kind !== 'categorical';
        const qualifiers = c.passage ? { passage: c.passage, method: 'simulated_extraction' } : rep.source === 'news' ? { text: rep.payload.text } : {};
        const claim = await one(`INSERT INTO analysis.claims(record_id,entity_id,variable_key,claim_kind,scope_key,qualifiers,value_num,value_text,unit_key,
            observed_start,observed_end,observed_time_quality,declared_origin_key,verified_origin_id)
          VALUES($1,$2,$3,'observation','',$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING claim_id`,
          [rec.record_id, entityId.get(c.entity), c.variable, qualifiers, numeric ? c.value : null, numeric ? null : c.value, numeric ? v.canonical_unit : null,
            iso(c.obsStart), iso(c.obsEnd), c.quality, rep.declared ?? null, rep.originVerified ? originId.get(rep.originKey) : null]);
        rep.claimIds.push(claim.claim_id);
      }
    }

    // relationships and reviews carry knowledge time, so stamp them with the scenario clock instead of "now"
    const byKey = new Map(reports.map(r => [r.key, r]));
    const atClock = ms => q("UPDATE ops.clock SET mode='fixed', fixed_at=$1", [iso(ms)]);
    let links = 0, reviews = 0;
    for (const rep of reports) {
      const link = (to, type, method, verified) => q('INSERT INTO core.record_links(from_record_id,to_record_id,link_type,method,verified) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [rep.recordId, to.recordId, type, method, verified]);
      if (rep.supersedes && byKey.get(rep.supersedes)) { await atClock(rep.emit); await link(byKey.get(rep.supersedes), 'supersedes', 'sequence_number', true); links++; }
      if (rep.copyOf && byKey.get(rep.copyOf)) { await atClock(rep.emit); await link(byKey.get(rep.copyOf), 'derived_from', 'declared_origin', false); links++; }
    }
    const rr = makeRng(seed, 'review');
    for (const rep of reports) {
      if (!SOURCE_DEFS[rep.source].requires_review || !rr.chance(params.review_rate)) continue;
      const when = rep.emit + rr.lognormal(45 * MIN, 0.6);
      if (when > w.tEnd) continue;
      await atClock(when);
      for (let k = 0; k < rep.claims.length; k++) {
        const c = rep.claims[k], mid = (c.obsStart + c.obsEnd) / 2, ok = matches(c.variable, c.value, w.valueAt(c.entity, c.variable, mid));
        const accept = ok ? rr.chance(0.85) : rr.chance(0.2);
        await q('INSERT INTO analysis.review_events(reviewer_id,decision,claim_id,rationale) VALUES($1,$2,$3,$4)', [reviewerId, accept ? 'accept' : 'reject', rep.claimIds[k],
          accept ? 'Simulated review: consistent with other evidence.' : 'Simulated review: inconsistent with other evidence.']);
        reviews++;
      }
    }
    await q("UPDATE ops.clock SET mode='system', fixed_at=NULL");

    // hidden ground truth
    await q('INSERT INTO sim.runs(run_key,scenario,seed,params,incident_id,timeline_start,timeline_end,summary) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [runKey, scenario, seed, params, incident.incident_id, iso(w.t0), iso(w.tEnd), { reports: reports.length, claims: reports.reduce((n, r) => n + r.claims.length, 0), links, reviews, channels }]);
    const rows = [];
    for (const [k, segs] of w.segments) { const [entity, variable] = k.split('|'); for (const s of segs) rows.push([entity, variable, iso(s.from), iso(s.to), typeof s.value === 'string' ? s.value : null, typeof s.value === 'number' ? s.value : null]); }
    for (let i = 0; i < rows.length; i += 2000) {
      const part = rows.slice(i, i + 2000);
      await q(`INSERT INTO sim.truth(run_key,entity_key,variable_key,valid_from,valid_to,value_text,value_num)
        SELECT $1, e, v, f::timestamptz, t::timestamptz, vt, vn FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::float8[]) AS x(e,v,f,t,vt,vn)`,
        [runKey, part.map(r => r[0]), part.map(r => r[1]), part.map(r => r[2]), part.map(r => r[3]), part.map(r => r[4]), part.map(r => r[5])]);
    }
    await client.query('COMMIT');
    return { incident_id: incident.incident_id, links, reviews, channels, truth_segments: rows.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
