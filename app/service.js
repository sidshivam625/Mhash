import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { one } from './db.js';
import { fail, str, hash, instant, observation, mapCsv, object } from './validation.js';
import { searchPassages, comparePassages, queryEmbedding } from './features/evidence-search.js';

export const modeOf = incident => ({live:'live',synthetic:'synthetic_scenario',archive:'historical_replay'})[incident.data_mode];
// '*' means every incident (demo roles). Real accounts list their incident keys.
export const canSee = (user, key) => !!user?.incidents.some(k => k === '*' || k === key);
const accepted = c => ['accepted','not_required'].includes(c.review_state);
export class Workspace {
  constructor(db, { dataDir = '.data', defaultTimeZone = 'UTC', ai = null } = {}) {
    this.db = db; this.dataDir = path.resolve(dataDir); this.defaultTimeZone = defaultTimeZone; this.ai = ai;
    this.overviewCache = new Map(); this.overviewPending = new Map(); this.overviewEpoch = new Map();
  }
  invalidateOverview(key) {
    this.overviewEpoch.set(key, (this.overviewEpoch.get(key) ?? 0) + 1);
    for (const entry of this.overviewCache.keys()) if (entry.startsWith(`${key}|`)) this.overviewCache.delete(entry);
  }
  // Presentation settings for an incident. A missing row means "use the deployment defaults".
  async settings(c, incident) {
    const row = await one(c,'SELECT time_zone, default_language, silence_factor FROM workspace.incident_settings WHERE incident_id=$1',[incident.incident_id]);
    return { time_zone: row?.time_zone ?? this.defaultTimeZone, default_language: row?.default_language ?? 'en', silence_factor: row?.silence_factor ?? null };
  }
  async incident(c, key, user) {
    const i = await one(c,'SELECT * FROM core.incidents WHERE incident_key=$1',[key]);
    if (!i || (i.visibility !== 'public' && !canSee(user,key))) fail('Incident not found.',404);
    return i;
  }
  permitted(user, key, roles) {
    if (!user) fail('Sign in to this workspace.',401);
    if (!roles.includes(user.role) || !canSee(user,key)) fail('This account cannot perform that action in this incident.',403);
  }
  async cutoff(c, supplied) {
    const {now} = await one(c,'SELECT ops.server_now() AS now');
    const cutoff = supplied ? instant(supplied,'Replay time') : now.toISOString();
    if (!cutoff || Date.parse(cutoff) > now.getTime()) fail('Replay cannot use a future cutoff.');
    return cutoff;
  }
  async bootstrap(user) {
    return this.db.transaction('read',async c => {
      const incidents = (await c.query(`SELECT incident_key,name,hazard_type,data_mode,description FROM core.incidents
        WHERE visibility='public' OR $2::boolean OR incident_key=ANY($1::text[])
        ORDER BY (data_mode='live') DESC,started_at DESC NULLS LAST,incident_key`,[user?.incidents ?? [],!!user?.incidents.includes("*")])).rows;
      const variables = (await c.query(`SELECT v.variable_key,v.display_name,v.value_kind,v.canonical_unit,
        u.symbol AS unit_symbol,v.allowed_values,v.valid_min,v.valid_max
        FROM ref.variables v LEFT JOIN ref.units u ON u.unit_key=v.canonical_unit ORDER BY v.display_name`)).rows;
      const entity_types=(await c.query('SELECT entity_type,description FROM ref.entity_types ORDER BY description')).rows;
      const units=(await c.query('SELECT unit_key,symbol FROM ref.units ORDER BY unit_key')).rows;
      return { incidents, variables, entity_types, units, now: await this.cutoff(c), user: user ? {role:user.role,name:user.name,incidents:user.incidents} : null };
    });
  }
  async evidence(c, incident, cutoff) {
    // The knowledge function, not receipt or observation time alone, gates every exploration read.
    const result = await c.query(`SELECT c.claim_id,c.record_id,e.entity_key,e.name,e.entity_type,c.variable_key,c.scope_key,
      c.value_num,c.value_text,c.unit_key,c.observed_start,c.observed_end,r.ingested_at,r.scenario_received_at,
      r.expires_at,r.valid_from,r.valid_to,r.payload->>'note' AS note,d.title AS source,o.name AS publisher,
      d.source_url,rs.review_state,c.verified_origin_id,c.declared_origin_key,
      EXTRACT(EPOCH FROM ($3::timestamptz-c.observed_end)) AS age_seconds,
      ST_AsGeoJSON(e.geom)::json AS geometry
      FROM core.current_versions_known_at($1,$3) r
      JOIN analysis.claims c ON c.record_id=r.record_id
      JOIN core.entities e ON e.entity_id=c.entity_id
      JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$2
      JOIN core.datasets d ON d.dataset_id=r.dataset_id JOIN core.organizations o ON o.org_id=d.publisher_org_id
      JOIN analysis.claim_review_state_at($3) rs ON rs.claim_id=c.claim_id
      WHERE (c.observed_end IS NULL OR c.observed_end<=$3) AND c.claim_kind='observation'
      ORDER BY c.observed_end DESC NULLS LAST,c.claim_id DESC LIMIT 1001`,[modeOf(incident),incident.incident_id,cutoff]);
    return { rows:JSON.parse(JSON.stringify(result.rows.slice(0,1000))), truncated:result.rows.length>1000 };
  }
  async overview(key, supplied, user) {
    if(supplied) this.permitted(user,key,['analyst']);
    return this.db.transaction('read',async c => {
      const incident = await this.incident(c,key,user), cutoff = await this.cutoff(c,supplied);
      if(supplied) return this.snapshot(c,incident,cutoff,user);
      // The same five-second knowledge window is requested by several staff screens at once. Keep the
      // cutoff with the snapshot, and recheck incident access before every cache hit.
      const epoch=this.overviewEpoch.get(key)??0;
      const cacheKey=`${key}|${user?.role??'public'}|${canSee(user,key)}|${Math.floor(Date.parse(cutoff)/5000)}|${epoch}`;
      const cached=this.overviewCache.get(cacheKey);
      if(cached) return cached;
      const pending=this.overviewPending.get(cacheKey);
      if(pending) return pending;
      const work=this.snapshot(c,incident,cutoff,user);
      this.overviewPending.set(cacheKey,work);
      try {
        const value=await work;
        if(this.overviewEpoch.get(key)===epoch || (epoch===0 && !this.overviewEpoch.has(key))) {
          if(this.overviewCache.size>=32) this.overviewCache.delete(this.overviewCache.keys().next().value);
          this.overviewCache.set(cacheKey,value);
        }
        return value;
      } finally { this.overviewPending.delete(cacheKey); }
    });
  }
  async evidenceSearch(key,{query='',similarTo=null,asOf=null,includeMeaning=false}={},user) {
    this.permitted(user,key,['analyst','responder']);
    if(asOf) this.permitted(user,key,['analyst']);
    if(typeof query!=='string' || query.length>240) fail('Search text must be at most 240 characters.');
    if(similarTo!==null && (!Number.isSafeInteger(similarTo) || similarTo<=0)) fail('Choose a valid report.');
    // Vertex may take seconds on a cold request; keep that network wait outside a database transaction.
    const precomputedEmbedding=includeMeaning && similarTo===null && typeof query==='string' && query.trim()
      ? await queryEmbedding(this.ai,query.trim()) : undefined;
    return this.db.transaction('read',async c=>{
      const incident=await this.incident(c,key,user),cutoff=await this.cutoff(c,asOf);
      return searchPassages(c,{mode:modeOf(incident),incidentId:incident.incident_id,cutoff,
        query,sourceClaimId:similarTo,ai:this.ai,includeMeaning,precomputedEmbedding});
    });
  }
  async evidenceCompare(key,{left,right,asOf=null},user) {
    this.permitted(user,key,['analyst','responder']);
    if(asOf) this.permitted(user,key,['analyst']);
    return this.db.transaction('read',async c=>{
      const incident=await this.incident(c,key,user),cutoff=await this.cutoff(c,asOf);
      return comparePassages(c,{mode:modeOf(incident),incidentId:incident.incident_id,cutoff,
        leftId:left,rightId:right});
    });
  }
  // The state of an incident as it was KNOWN at `cutoff`. Every public feature (changes, cards, routes, silence)
  // is built on this one function so they cannot disagree about what is fresh.
  async snapshot(c, incident, cutoff, user) {
    const key = incident.incident_key;
    {
      const {rows:evidence,truncated} = await this.evidence(c,incident,cutoff);
      const assets = (await c.query(`SELECT e.entity_key,e.name,e.entity_type,ST_AsGeoJSON(e.geom)::json AS geometry,
        m.variable_key FROM analysis.coverage_inventories i JOIN analysis.inventory_members m USING(inventory_id)
        JOIN core.entities e USING(entity_id) WHERE i.incident_id=$1 ORDER BY e.entity_key,m.variable_key LIMIT 500`,[incident.incident_id])).rows;
      const entities = (await c.query(`SELECT e.entity_key,e.name,e.entity_type,ST_AsGeoJSON(e.geom)::json AS geometry
        FROM core.entities e JOIN core.entity_incidents ei USING(entity_id) WHERE ei.incident_id=$1 ORDER BY e.name LIMIT 500`,[incident.incident_id])).rows;
      const submission_fields=(await c.query(`SELECT DISTINCT e.entity_key,m.variable_key
        FROM analysis.inventory_members m JOIN analysis.coverage_inventories i USING(inventory_id)
        JOIN core.entities e USING(entity_id) JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=i.incident_id
        JOIN ref.variables v USING(variable_key) WHERE i.incident_id=$1 AND v.causal_policy='causal_ok'
        ORDER BY e.entity_key,m.variable_key LIMIT 1000`,[incident.incident_id])).rows;
      const channels=(await c.query(`SELECT w.channel FROM workspace.incident_channels w JOIN core.datasets d USING(dataset_id)
        WHERE w.incident_id=$1 AND d.active AND d.requires_review AND d.data_mode=$2`,[incident.incident_id,incident.data_mode])).rows.map(r=>r.channel);
      let replay_range=null;
      if(user?.role==='analyst' && canSee(user,key)) {
        const range=await one(c,`SELECT min(k.knowledge_at) AS first_known_at,ops.server_now() AS server_now
          FROM core.records_known_at($1,ops.server_now()) r
          JOIN core.record_knowledge k USING(record_id)
          JOIN ref.mode_bases b ON b.mode_key=$1 AND b.knowledge_basis=k.knowledge_basis
          WHERE EXISTS(SELECT 1 FROM analysis.claims cl JOIN core.entity_incidents ei USING(entity_id)
            WHERE cl.record_id=r.record_id AND ei.incident_id=$2)`,[modeOf(incident),incident.incident_id]);
        replay_range=range.first_known_at?range:null;
      }
      const rules = (await c.query('SELECT * FROM analysis.freshness_rules ORDER BY rule_id DESC')).rows;
      const groups = new Map();
      for (const a of assets) groups.set(JSON.stringify([a.entity_key,a.variable_key,'']),{...a,scope_key:''});
      for (const e of evidence) {
        const id = JSON.stringify([e.entity_key,e.variable_key,e.scope_key]);
        // Replace an unscoped inventory placeholder with observed scopes of that same property.
        if (e.scope_key) groups.delete(JSON.stringify([e.entity_key,e.variable_key,'']));
        groups.set(id,e);
      }
      const cards = [];
      for (const item of [...groups.values()].slice(0,100)) {
        const claims = evidence.filter(e=>e.entity_key===item.entity_key && e.variable_key===item.variable_key && e.scope_key===item.scope_key);
        const latest = await one(c,`SELECT *,EXTRACT(EPOCH FROM observation_age) AS age_seconds,
          EXTRACT(EPOCH FROM delivery_delay) AS delay_seconds FROM analysis.latest_observation($1,$2,$3,$4,NULL,$5)`,
          [item.entity_key,item.variable_key,modeOf(incident),cutoff,item.scope_key]);
        const current = claims.find(e=>e.claim_id===latest.latest_accepted_claim_id);
        const rule = rules.find(r=>r.variable_key===item.variable_key && r.entity_type===item.entity_type)
          ?? rules.find(r=>r.variable_key===item.variable_key && r.entity_type===null);
        const age = latest.age_seconds===null?null:Number(latest.age_seconds);
        let freshness = !current ? (claims.length ? 'unconfirmed':'missing') : !rule ? 'no_rule' : age>rule.max_age_seconds ? 'stale':'recent';
        if (!current && claims.some(e=>!e.observed_end && accepted(e))) freshness='unknown_time';
        const applicable = claims.filter(e=>e.review_state!=='rejected' && (!e.valid_from || e.valid_from<=cutoff) && (!e.valid_to || e.valid_to>=cutoff));
        let comparison = null, possibleChange = null;
        comparisons: for (let a=0;a<applicable.length;a++) for (let b=a+1;b<applicable.length;b++) {
          const left=applicable[a],right=applicable[b];
          if (left.unit_key!==right.unit_key || !left.observed_end || !right.observed_end) continue;
          if ((left.value_text ?? left.value_num)===(right.value_text ?? right.value_num)) continue;
          if (left.value_num!==null || right.value_num!==null) continue; // Numeric tolerances need a defined property policy.
          const overlaps=left.observed_start<=right.observed_end && right.observed_start<=left.observed_end;
          const candidate={kind:overlaps?'disagreement':'possible_state_change',pending:!accepted(left)||!accepted(right),claim_ids:[left.claim_id,right.claim_id]};
          if(overlaps){comparison=candidate;break comparisons;}
          possibleChange??=candidate;
        }
        comparison??=possibleChange;
        cards.push({entity_key:item.entity_key,name:item.name,entity_type:item.entity_type,geometry:item.geometry,
          variable_key:item.variable_key,scope_key:item.scope_key,current:current ?? null,latest_report:claims[0] ?? null,
          freshness,comparison,age_seconds:age,delay_seconds:latest.delay_seconds===null?null:Number(latest.delay_seconds),
          verified_origins:latest.verified_origin_count,rule:rule ?? null,evidence_count:claims.length,
          expired:!!current?.expires_at && current.expires_at<=cutoff});
      }
      return {incident:{incident_key:key,name:incident.name,data_mode:incident.data_mode},cutoff,time_zone:(await this.settings(c,incident)).time_zone,cards,entities,submission_fields,channels,replay_range,evidence,truncated:truncated||groups.size>100,
        coverage:{tracked_properties:assets.length,complete_inventory:assets.length>0},model_status:'not_connected'};
    }
  }
  async channel(c, incident, channel) {
    const d=await one(c,`SELECT d.* FROM workspace.incident_channels w JOIN core.datasets d USING(dataset_id)
      WHERE w.incident_id=$1 AND w.channel=$2 AND d.active`,[incident.incident_id,channel]);
    if (!d || d.data_mode!==incident.data_mode || !d.requires_review) fail('A reviewed submission channel is not configured for this incident.',409);
    return d;
  }
  async actor(c,key) {
    const a=await one(c,'SELECT actor_id FROM ops.actors WHERE actor_key=$1 AND active',[key]);
    if (!a) fail('Submission identity is not configured.',503); return a.actor_id;
  }
  async validate(c,incident,item,now) {
    const e=await one(c,`SELECT e.* FROM core.entities e JOIN core.entity_incidents ei USING(entity_id)
      WHERE e.entity_key=$1 AND ei.incident_id=$2`,[item.entity_key,incident.incident_id]);
    if (!e || e.data_mode!==incident.data_mode) fail('Place is not part of this incident.');
    const v=await one(c,`SELECT v.* FROM ref.variables v WHERE v.variable_key=$1 AND v.causal_policy='causal_ok'
      AND EXISTS(SELECT 1 FROM analysis.inventory_members m JOIN analysis.coverage_inventories i USING(inventory_id)
        WHERE i.incident_id=$2 AND m.entity_id=$3 AND m.variable_key=v.variable_key)`,[item.variable_key,incident.incident_id,e.entity_id]);
    if (!v) fail('This property is not configured for this place in the incident inventory.');
    if (item.observed_at && Date.parse(item.observed_at)>Date.parse(now)) fail('Observation is in the future.');
    let num=null,text=null;
    if (v.value_kind==='categorical') { text=String(item.value); if (!v.allowed_values.includes(text)) fail(`Choose one of: ${v.allowed_values.join(', ')}.`); }
    else {
      if (typeof item.value==='string' && !item.value.trim()) fail('A numeric observation needs a value.');
      num=Number(item.value);
      if (!Number.isFinite(num) || (v.value_kind==='count' && !Number.isInteger(num)) || (v.valid_min!==null && num<v.valid_min) || (v.valid_max!==null && num>v.valid_max)) fail('Numeric observation is outside the permitted range.');
    }
    if (item.unit_key && item.unit_key!==v.canonical_unit) fail(`Use the canonical unit: ${v.canonical_unit ?? 'none'}.`);
    return {...item,entity_id:e.entity_id,value_num:num,value_text:text,unit_key:v.canonical_unit};
  }
  async preserve(bytes) {
    const checksum=hash(bytes); await mkdir(this.dataDir,{recursive:true});
    const filename=path.join(this.dataDir,checksum);
    try { await writeFile(filename,bytes,{flag:'wx',mode:0o600}); } catch(error) { if(error.code!=='EEXIST') throw error; }
    return {sha256:checksum,storage_uri:`sha256:${checksum}`,byte_size:Buffer.byteLength(bytes)};
  }
  async raw(c,dataset,blob,media='application/json') {
    const args=[dataset.dataset_id,blob.sha256,blob.byte_size,blob.storage_uri,media];
    await c.query(`INSERT INTO raw.objects(dataset_id,sha256,byte_size,storage_uri,media_type) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(dataset_id,sha256) DO NOTHING`,args);
    return (await one(c,'SELECT object_id FROM raw.objects WHERE dataset_id=$1 AND sha256=$2',args.slice(0,2))).object_id;
  }
  async insert(c,dataset,item,actor,rawId,key) {
    const canonical=JSON.stringify({entity_key:item.entity_key,variable_key:item.variable_key,value_num:item.value_num,
      value_text:item.value_text,unit_key:item.unit_key,observed_at:item.observed_at,scope_key:item.scope_key,note:item.note??''});
    const digest=hash(canonical);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`${dataset.dataset_id}:${key}`]);
    const existing=await one(c,'SELECT record_id,content_sha256 FROM core.records WHERE dataset_id=$1 AND logical_record_key=$2 ORDER BY record_id DESC LIMIT 1',[dataset.dataset_id,key]);
    if(existing) {
      if(existing.content_sha256!==digest) fail('Identifier was already used with different content. Use a new identifier for a correction.',409);
      return {duplicate:true,record_id:existing.record_id};
    }
    const record=await one(c,`INSERT INTO core.records(dataset_id,raw_object_id,entity_id,logical_record_key,version_key,
      record_kind,data_mode,observed_start,observed_end,observed_time_quality,scenario_received_at,payload,content_sha256,normalization_version,submitted_by)
      VALUES($1,$2,$3,$4,$5::text,'state',$6,$7,$7,$8,CASE WHEN $6='synthetic' THEN ops.server_now() END,$9,$5::ops.sha256_hex,'workspace-v1',$10)
      RETURNING record_id,ingested_at`,[dataset.dataset_id,rawId,item.entity_id,key,digest,dataset.data_mode,item.observed_at,
      item.observed_at?'exact':'unknown',{note:item.note??'',method:'structured_observation'},actor]);
    const claim=await one(c,`INSERT INTO analysis.claims(record_id,entity_id,variable_key,claim_kind,scope_key,value_num,value_text,unit_key)
      VALUES($1,$2,$3,'observation',$4,$5,$6,$7) RETURNING claim_id`,[record.record_id,item.entity_id,item.variable_key,item.scope_key,item.value_num,item.value_text,item.unit_key]);
    if(item.value_num!==null) await c.query(`INSERT INTO core.record_values(record_id,variable_key,value_num,unit_key,normalization_version)
      VALUES($1,$2,$3,$4,'workspace-v1')`,[record.record_id,item.variable_key,item.value_num,item.unit_key]);
    return {...record,claim_id:claim.claim_id,duplicate:false};
  }
  async submit(key,input,user) {
    const item=observation(input),channel=user?.role==='responder'?'responder':'public';
    if(user) this.permitted(user,key,['analyst','responder']);
    const result=await this.db.transaction('ingest',async c=>{
      const incident=await this.incident(c,key,user);
      if(incident.data_mode==='archive') fail('Archived incidents are read-only.',409);
      const dataset=await this.channel(c,incident,channel),now=await this.cutoff(c);
      const normalized=await this.validate(c,incident,item,now);
      const actor=await this.actor(c,user?.actor_key??'workspace-public');
      const blob=await this.preserve(JSON.stringify(item)),rawId=await this.raw(c,dataset,blob);
      const result=await this.insert(c,dataset,normalized,actor,rawId,`${actor}:${item.client_id}`);
      await c.query(`INSERT INTO raw.collection_events(dataset_id,object_id,attempt_started_at,attempt_finished_at,outcome,record_count,latest_observation_at,adapter_version)
        VALUES($1,$2,ops.server_now(),ops.server_now(),'success',$3,$4,'structured-v1')`,[dataset.dataset_id,rawId,result.duplicate?0:1,item.observed_at]);
      return {...result,review_state:'pending',observed_at:item.observed_at};
    });
    this.invalidateOverview(key);
    return result;
  }
  async preview(key,input,user) {
    this.permitted(user,key,['analyst']);
    object(input,['csv','mapping'],['csv']);
    const rows=mapCsv(input.csv,input.mapping??{});
    return this.db.transaction('ingest',async c=>{
      const incident=await this.incident(c,key,user),dataset=await this.channel(c,incident,'import');
      if(incident.data_mode==='archive') fail('Archive import requires a historical-availability adapter; this workspace supports live and synthetic observations.',409);
      const now=await this.cutoff(c),normalized=[],outcomes=[],seen=new Map();
      for(const row of rows) {
        try {
          const recordKey=str(row.record_key,'Record identifier',200);
          const item=observation({client_id:recordKey,entity_key:row.entity_key,variable_key:row.variable_key,value:row.value,
            observed_at:row.observed_at,scope_key:row.scope_key,unit_key:row.unit_key});
          const n=await this.validate(c,incident,item,now);
          const digest=hash(JSON.stringify(n));
          if(seen.has(recordKey)) fail('Duplicate record identifier within this file.');
          seen.set(recordKey,digest);
          normalized.push({...n,record_key:recordKey,row:row.row});
          outcomes.push({row:row.row,status:'ready',entity_key:n.entity_key,variable_key:n.variable_key,observed_at:n.observed_at,value:n.value_text??n.value_num,scope_key:n.scope_key});
        } catch(error) { if(!error.status) throw error; outcomes.push({row:row.row,status:'quarantine',reason:error.message}); }
      }
      const blob=await this.preserve(input.csv),rawId=await this.raw(c,dataset,blob,'text/csv');
      const jobId=randomUUID(),actor=await this.actor(c,user.actor_key);
      const preview={total:rows.length,ready:normalized.length,quarantined:rows.length-normalized.length,unknown_times:normalized.filter(r=>!r.observed_at).length,outcomes};
      await c.query(`INSERT INTO workspace.import_jobs(job_id,incident_id,dataset_id,actor_id,raw_object_id,mapping,preview)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[jobId,incident.incident_id,dataset.dataset_id,actor,rawId,input.mapping??{},preview]);
      return {job_id:jobId,...preview};
    });
  }
  async commit(key,jobId,user) {
    this.permitted(user,key,['analyst']);
    if(!/^[0-9a-f-]{36}$/i.test(jobId)) fail('Invalid import identifier.');
    const result=await this.db.transaction('ingest',async c=>{
      const incident=await this.incident(c,key,user),actor=await this.actor(c,user.actor_key);
      const job=await one(c,`SELECT j.*,o.sha256 FROM workspace.import_jobs j JOIN raw.objects o ON o.object_id=j.raw_object_id
        WHERE j.job_id=$1 AND j.incident_id=$2 AND j.actor_id=$3 FOR UPDATE OF j`,[jobId,incident.incident_id,actor]);
      if(!job) fail('Import not found.',404);
      if(job.status==='committed') return job.result;
      const bytes=await readFile(path.join(this.dataDir,job.sha256));
      if(hash(bytes)!==job.sha256) fail('Stored import checksum mismatch.',409);
      const dataset=await this.channel(c,incident,'import');
      if(dataset.dataset_id!==job.dataset_id) fail('The import channel changed. Preview the file again.',409);
      const rows=mapCsv(bytes.toString('utf8'),job.mapping),now=await this.cutoff(c);
      const result={imported:0,duplicates:0,quarantined:0,job_id:jobId};
      let latestObservation=null;
      for(const row of rows) {
        const outcome=job.preview.outcomes.find(o=>o.row===row.row);
        if(outcome.status==='quarantine') {
          await c.query(`INSERT INTO raw.quarantine(dataset_id,object_id,locator,reason_code,excerpt)
            VALUES($1,$2,$3,'IMPORT_VALIDATION',$4)`,[dataset.dataset_id,job.raw_object_id,`row:${row.row}`,outcome.reason.slice(0,500)]);
          result.quarantined++; continue;
        }
        const item=observation({client_id:row.record_key,entity_key:row.entity_key,variable_key:row.variable_key,value:row.value,observed_at:row.observed_at,scope_key:row.scope_key,unit_key:row.unit_key});
        const n=await this.validate(c,incident,item,now);
        if(n.observed_at && (!latestObservation || n.observed_at>latestObservation))latestObservation=n.observed_at;
        const stored=await this.insert(c,dataset,n,actor,job.raw_object_id,`import:${row.record_key}`);
        result[stored.duplicate?'duplicates':'imported']++;
      }
      await c.query(`UPDATE workspace.import_jobs SET status='committed',result=$2 WHERE job_id=$1`,[jobId,result]);
      await c.query(`INSERT INTO raw.collection_events(dataset_id,object_id,attempt_started_at,attempt_finished_at,outcome,record_count,latest_observation_at,adapter_version)
        VALUES($1,$2,ops.server_now(),ops.server_now(),'success',$3,$4,'csv-v1')`,[dataset.dataset_id,job.raw_object_id,result.imported,latestObservation]);
      return result;
    });
    this.invalidateOverview(key);
    return result;
  }
  async review(key,input,user) {
    this.permitted(user,key,['analyst']);
    object(input,['claim_id','decision','rationale'],['claim_id','decision','rationale']);
    if(!/^\d+$/.test(String(input.claim_id))) fail('Invalid claim identifier.');
    if(!['accept','reject','needs_info'].includes(input.decision)) fail('Unsupported review decision.');
    const rationale=str(input.rationale,'Review rationale',2000);
    const result=await this.db.transaction('review',async c=>{
      const incident=await this.incident(c,key,user),actor=await this.actor(c,user.actor_key);
      const claim=await one(c,`SELECT c.claim_id,r.submitted_by FROM analysis.claims c JOIN core.records r USING(record_id)
        JOIN core.entity_incidents ei ON ei.entity_id=c.entity_id WHERE c.claim_id=$1 AND ei.incident_id=$2`,[input.claim_id,incident.incident_id]);
      if(!claim) fail('Claim not found.',404);
      if(claim.submitted_by===actor) fail('Ask another reviewer to review your own import or observation.',403);
      const result=await one(c,`INSERT INTO analysis.review_events(reviewer_id,claim_id,decision,rationale)
        VALUES($1,$2,$3,$4) RETURNING review_id,created_at`,[actor,input.claim_id,input.decision,rationale]);
      await c.query(`INSERT INTO ops.audit_events(actor_id,action,object_ref,outcome) VALUES($1,'claim.review',$2,'allowed')`,[actor,`claim:${input.claim_id}`]);
      return result;
    });
    this.invalidateOverview(key);
    return result;
  }
  async sources(key,user) {
    this.permitted(user,key,['analyst']);
    return this.db.transaction('read',async c=>{
      const incident=await this.incident(c,key,user);
      return (await c.query(`SELECT d.dataset_key,d.title,d.update_mode,d.requires_review,h.health,h.last_attempt_at,
        h.last_success_at,h.newest_observation_at FROM core.datasets d LEFT JOIN raw.source_health h USING(dataset_key)
        WHERE d.dataset_id IN (SELECT dataset_id FROM workspace.incident_channels WHERE incident_id=$1
          UNION SELECT dataset_id FROM workspace.incident_feeds WHERE incident_id=$1)
        ORDER BY d.title`,[incident.incident_id])).rows;
    });
  }
  // Verification tasks are created and moved along by the engine (app/engine). Analysts see every task with the evidence
  // that answers it; a responder sees only the ones still open.
  async tasks(key,user) {
    this.permitted(user,key,['analyst','responder']);
    return this.db.transaction('read',async c=>{
      const incident=await this.incident(c,key,user);
      const tasks=(await c.query(`SELECT t.task_id,t.status,t.priority_rank,t.priority_policy,t.priority_factors,t.reason_codes,t.required_observation,
          t.assigned_role,t.created_at,t.desired_observation_after,t.variable_key,e.entity_key,e.name,e.entity_type,r.resolved_at,
          COALESCE((SELECT json_agg(json_build_object('claim_id',c.claim_id,'review_state',s.review_state,'observed_end',c.observed_end,
              'value_num',c.value_num,'value_text',c.value_text,'unit_key',c.unit_key) ORDER BY c.observed_end DESC)
            FROM analysis.claims c JOIN analysis.claim_review_state s USING(claim_id)
            WHERE c.entity_id=t.entity_id AND c.variable_key=t.variable_key AND c.observed_end IS NOT NULL
              AND (t.desired_observation_after IS NULL OR c.observed_end>=t.desired_observation_after)),'[]'::json) AS answers
        FROM analysis.verification_tasks t JOIN core.entities e USING(entity_id)
        JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$1
        LEFT JOIN analysis.task_resolutions r USING(task_id)
        WHERE left(t.dedupe_key,length($2))=$2 AND (NOT $3::boolean OR t.status NOT IN ('resolved','cancelled'))
        ORDER BY (t.status IN ('resolved','cancelled')),t.priority_rank NULLS LAST,t.task_id LIMIT 300`,
        [incident.incident_id,`${key}|`,user.role==='responder'])).rows;
      // The reason codes are the database's own vocabulary; its descriptions are what people read.
      const reasons=Object.fromEntries((await c.query('SELECT code,description FROM ref.reason_codes')).rows.map(r=>[r.code,r.description]));
      return {tasks,reasons};
    });
  }
  // An analyst records that reviewed evidence answers a task. The resolution itself is written by the engine's next run,
  // because only the engine role may close a task. The database refuses evidence about another place, property or time.
  async resolveTask(key,input,user) {
    this.permitted(user,key,['analyst']);
    object(input,['task_id','claim_ids','rationale'],['task_id','claim_ids','rationale']);
    if(!/^\d+$/.test(String(input.task_id))) fail('Invalid task identifier.');
    if(!Array.isArray(input.claim_ids) || input.claim_ids.length<1 || input.claim_ids.length>10 || !input.claim_ids.every(id=>/^\d+$/.test(String(id)))) fail('Choose one to ten reviewed reports that answer this task.');
    const ids=[...new Set(input.claim_ids.map(String))],rationale=str(input.rationale,'Resolution note',2000);
    return this.db.transaction('review',async c=>{
      const incident=await this.incident(c,key,user),actor=await this.actor(c,user.actor_key);
      const task=await one(c,`SELECT t.* FROM analysis.verification_tasks t JOIN core.entity_incidents ei ON ei.entity_id=t.entity_id AND ei.incident_id=$2
        WHERE t.task_id=$1 AND left(t.dedupe_key,length($3))=$3`,[input.task_id,incident.incident_id,`${key}|`]);
      if(!task) fail('Task not found.',404);
      if(['resolved','cancelled'].includes(task.status)) fail('This task is already closed.',409);
      const claims=(await c.query(`SELECT c.claim_id,c.entity_id,c.variable_key,c.observed_end,s.review_state,r.submitted_by
        FROM analysis.claims c JOIN core.records r USING(record_id) JOIN analysis.claim_review_state s USING(claim_id)
        WHERE c.claim_id=ANY($1::bigint[])`,[ids])).rows;
      if(claims.length!==ids.length) fail('Report not found.',404);
      for(const claim of claims) {
        if(claim.entity_id!==task.entity_id || claim.variable_key!==task.variable_key) fail('Each report must be about the place and property this task asks about.');
        if(!claim.observed_end || (task.desired_observation_after && claim.observed_end<task.desired_observation_after)) fail('Each report must have been observed after the task was raised.');
        if(!['accepted','not_required'].includes(claim.review_state)) fail('Accept the report in the review queue before using it to close a task.',409);
        if(claim.submitted_by===actor) fail('Ask another reviewer to close a task with evidence you submitted.',403);
      }
      const review=await one(c,`INSERT INTO analysis.review_events(reviewer_id,task_id,decision,rationale) VALUES($1,$2,'resolve',$3) RETURNING review_id,created_at`,[actor,task.task_id,rationale]);
      for(const id of ids) await c.query('INSERT INTO analysis.review_evidence(review_id,claim_id) VALUES($1,$2)',[review.review_id,id]);
      await c.query(`INSERT INTO ops.audit_events(actor_id,action,object_ref,outcome) VALUES($1,'task.resolve',$2,'allowed')`,[actor,`task:${task.task_id}`]);
      return {...review,task_id:task.task_id,status:task.status,pending_engine:true};
    });
  }
  async checks(key,user) {
    this.permitted(user,key,['responder']);
    return this.db.transaction('read',async c=>{
      const incident=await this.incident(c,key,user),actor=await this.actor(c,user.actor_key);
      return (await c.query(`SELECT t.task_id,t.status,t.required_observation,t.variable_key,t.due_at,t.priority_rank,
          t.reason_codes,t.desired_observation_after,e.entity_key,e.name,
          (SELECT coalesce(jsonb_object_agg(rc.code,rc.description),'{}'::jsonb) FROM ref.reason_codes rc
            WHERE rc.code=ANY(t.reason_codes)) AS reason_descriptions
        FROM analysis.verification_tasks t JOIN core.entities e USING(entity_id)
        JOIN core.entity_incidents ei USING(entity_id)
        WHERE ei.incident_id=$1 AND left(t.dedupe_key,length($3))=$3 AND t.status NOT IN ('resolved','cancelled')
          AND (t.assigned_actor_id=$2 OR (t.assigned_actor_id IS NULL AND t.assigned_role='responder'))
        ORDER BY t.priority_rank NULLS LAST,t.task_id LIMIT 100`,[incident.incident_id,actor,`${key}|`])).rows;
    });
  }
}
