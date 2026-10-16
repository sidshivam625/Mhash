// Actual HTTP + PostgreSQL boundary, always in an owned disposable database.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { loadEnvFile } from 'node:process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { database } from '../db.js';
import { Workspace } from '../service.js';
import { createApp } from '../server.js';
import { loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';
import { PublicFeatures } from '../features/public.js';
import { fakeGoogle, signInAs } from './fake-google.js';
import { parseUsers } from '../auth.js';

if(existsSync('.env')) loadEnvFile('.env');
const suffix=randomBytes(5).toString('hex'),scratch=`ft_web_test_${suffix}`;
const config={host:'127.0.0.1',port:Number(process.env.FT_DB_PORT??55432),user:process.env.FT_DB_OWNER??'ft_owner',password:process.env.FT_DB_PASSWORD};
const admin=new pg.Client({...config,database:'postgres'});await admin.connect();
let db,owner,server,dir;const roles=[];
let checks=0;
function ok(name){checks++;console.log(`ok - ${name}`);}
try {
  await admin.query(`CREATE DATABASE ${scratch}`);
  for(const task of ['migrate','fixtures']) {
    const result=spawnSync('docker',['compose','run','--rm','-e',`PGDATABASE=${scratch}`,task],{encoding:'utf8',maxBuffer:2*1024*1024});
    if(result.status!==0)throw new Error(`${task} failed: ${result.stderr}\n${result.stdout}`);
  }
  owner=new pg.Client({...config,database:scratch});await owner.connect();
  await owner.query("UPDATE ops.meta SET value='test' WHERE key='db_profile'");
  await owner.query("UPDATE ops.clock SET mode='fixed',fixed_at='2026-10-14T08:00:00Z'");
  await owner.query("INSERT INTO core.incidents(incident_key,name,hazard_type,data_mode) VALUES('private-incident','Restricted incident','flood','live')");
  const env={};
  for(const[kind,group]of Object.entries({READ:'ft_analyst',INGEST:'ft_collector',REVIEW:'ft_api'})){
    const role=`ft_web_${kind.toLowerCase()}_${suffix}`,password=randomBytes(24).toString('hex');roles.push(role);
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' IN ROLE ${group}`);
    env[`APP_${kind}_DATABASE_URL`]=`postgresql://${role}:${password}@127.0.0.1:${config.port}/${scratch}`;
  }
  await mkdir('db/.tmp',{recursive:true});
  dir=await mkdtemp(path.resolve('db/.tmp/web-'));
  db=database(env);
  // Staff sign in through the real Google flow against a fake Google; the server alone decides each person's role.
  const people=[
    {email:'analyst@example.com',role:'analyst',name:'Analyst',actor_key:'workspace-analyst',incidents:['demo-flood-01']},
    {email:'responder@example.com',role:'responder',name:'Responder',actor_key:'workspace-responder',incidents:['demo-flood-01']},
    {email:'reviewer@example.com',role:'analyst',name:'Second reviewer',actor_key:'fixture-reviewer',incidents:['demo-flood-01']}
  ];
  const fake=fakeGoogle({users:parseUsers(JSON.stringify(people))});
  const cfg=loadConfig({}),ai=createAi(cfg),workspace=new Workspace(db,{dataDir:dir});
  let tick=0; // every call looks later than the cache window, so the shared snapshot is rebuilt after the test moves the DB clock
  const features=new PublicFeatures({workspace,db,cfg,ai,now:()=>(tick+=60000)});
  await mkdir(path.join(dir,'web'));await writeFile(path.join(dir,'web','index.html'),'<!doctype html><title>SIGNAL app</title>');
  server=createApp({workspace,features,ai,cfg,authMode:'google',google:fake.google,rates:{write:1000,read:1000,ai:1000,login:1000},webRoot:path.join(dir,'web')});server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`;
  async function req(route,body,cookie){const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();return{status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]};}
  const route='/api/incidents/demo-flood-01/';
  const analyst=(await signInAs(base,fake,{email:people[0].email,name:people[0].name})).cookie;
  const responder=(await signInAs(base,fake,{email:people[1].email,name:people[1].name})).cookie;
  const reviewer=(await signInAs(base,fake,{email:people[2].email,name:people[2].name})).cookie;
  const boot=await req('/api/bootstrap');assert.equal(boot.status,200);assert(!boot.data.incidents.some(i=>i.incident_key==='private-incident'));
  assert.equal((await req('/api/incidents/private-incident/overview')).status,404);ok('public list and object reads exclude restricted incident');
  assert.equal((await req(route+'overview?as_of=2026-10-14T05:06:00Z')).status,401);
  assert.equal((await req(route+'overview?as_of=2026-10-14T05:06:00Z',undefined,responder)).status,403);
  const publicCurrent=await req(route+'overview');assert.equal(publicCurrent.data.cutoff,'2026-10-14T08:00:00.000Z');assert.equal(publicCurrent.data.replay_range,null);
  const replay=await req(route+'overview?as_of=2026-10-14T05:06:00Z',undefined,analyst);assert.equal(replay.status,200,JSON.stringify(replay.data));
  assert.equal(replay.data.replay_range.first_known_at,'2026-10-14T04:34:00.000Z');
  assert(replay.data.submission_fields.some(f=>f.entity_key==='shelter-a'&&f.variable_key==='capacity_remaining'));
  const road=replay.data.cards.find(c=>c.entity_key==='road-r12');assert.equal(road.current.value_text,'open');assert.equal(road.age_seconds,2160);assert.equal(road.freshness,'stale');assert.equal(road.comparison.kind,'possible_state_change');
  assert.equal(replay.data.cards.find(c=>c.variable_key==='operational_status').freshness,'missing');ok('exploration uses per-property DB age and distinguishes possible change from contradiction');
  assert.equal((await req(route+'overview?as_of=2030-01-01T00:00:00Z',undefined,analyst)).status,400);
  assert.equal((await req(route+'overview?mode=live')).status,400);ok('future replay and client-selected processing mode are rejected');
  const input={client_id:'offline-001',entity_key:'road-r12',variable_key:'accessibility',value:'blocked',observed_at:'2026-10-14T07:20:00Z',scope_key:'direction=eastbound;section=bridge approach',note:'<img src=x onerror=alert(1)>'};
  const before=Number((await owner.query('SELECT count(*) FROM core.records')).rows[0].count);
  for(const extra of ['received_at','role','review_state','data_mode','verified_origin_id'])assert.equal((await req(route+'observations',{...input,[extra]:'forged'})).status,400);
  assert.equal(Number((await owner.query('SELECT count(*) FROM core.records')).rows[0].count),before);ok('mass assignment denied without database writes');
  const sent=await req(route+'observations',input);assert.equal(sent.status,201,JSON.stringify(sent.data));
  const concurrent=await Promise.all([req(route+'observations',input),req(route+'observations',input)]);assert(concurrent.every(r=>r.status===201&&r.data.duplicate));
  assert.equal(Number((await owner.query('SELECT count(*) FROM core.records')).rows[0].count),before+1);
  assert.equal((await req(route+'observations',{...input,value:'open'})).status,409);ok('concurrent offline retries create one immutable observation; identifier reuse with different content rejected');
  const received=await owner.query('SELECT ingested_at,observed_end FROM core.records WHERE record_id=$1',[sent.data.record_id]);
  assert.equal(received.rows[0].ingested_at.toISOString(),'2026-10-14T08:00:00.000Z');assert.equal(received.rows[0].observed_end.toISOString(),input.observed_at.replace('Z','.000Z'));ok('server receipt remains separate from offline observation time');
  assert.equal((await req(route+'observations',{...input,client_id:'future',observed_at:'2026-10-14T09:00:00Z'})).status,400);
  assert.equal((await req(route+'observations',{...input,client_id:'other',entity_key:'shelter-a'})).status,400);ok('future observations and property/entity mismatches rejected');
  assert.equal((await req(route+'reviews',{claim_id:sent.data.claim_id,decision:'accept',rationale:'test'})).status,401);
  assert.equal((await req(route+'reviews',{claim_id:sent.data.claim_id,decision:'accept',rationale:'test'},responder)).status,403);
  await owner.query("UPDATE ops.clock SET fixed_at='2026-10-14T08:01:00Z'");
  assert.equal((await req(route+'reviews',{claim_id:sent.data.claim_id,decision:'accept',rationale:'Confirmed by reviewer'},analyst)).status,201);
  const after=await req(route+'overview');assert.equal(after.data.cards.find(c=>c.entity_key==='road-r12').current.value_text,'blocked');
  const past=await req(route+'overview?as_of=2026-10-14T08:00:30Z',undefined,analyst);assert.equal(past.data.evidence.find(c=>c.claim_id===sent.data.claim_id).review_state,'pending');assert.equal(past.data.cards.find(c=>c.entity_key==='road-r12').current.value_text,'open');ok('review permissions enforced and later review cannot leak into earlier replay');
  const unknown=await req(route+'observations',{...input,client_id:'unknown-time',observed_at:null});assert.equal(unknown.status,201);ok('unknown times are preserved without invented freshness');
  const csv='record_key,entity_key,variable_key,value,observed_at,scope_key,unit_key\nrow-001,shelter-a,capacity_remaining,12,2026-10-14T07:00:00Z,,count\nrow-002,shelter-a,capacity_remaining,-2,2026-10-14T07:00:00Z,,count';
  assert.equal((await req(route+'imports/preview',{csv})).status,401);assert.equal((await req(route+'imports/preview',{csv},responder)).status,403);
  const preview=await req(route+'imports/preview',{csv},analyst);assert.equal(preview.status,201,JSON.stringify(preview.data));assert.equal(preview.data.ready,1);assert.equal(preview.data.quarantined,1);
  const job=preview.data.job_id;
  assert.equal((await req(route+`imports/${job}/commit`,{},reviewer)).status,404);
  const committed=await req(route+`imports/${job}/commit`,{},analyst);assert.equal(committed.status,200,JSON.stringify(committed.data));assert.equal(committed.data.imported,1);assert.equal(committed.data.quarantined,1);
  assert.deepEqual((await req(route+`imports/${job}/commit`,{},analyst)).data,committed.data);ok('CSV preview, quarantine, scoped job ownership and idempotent commit work through HTTP');
  const imported=(await owner.query("SELECT c.claim_id FROM analysis.claims c JOIN core.records r USING(record_id) WHERE r.logical_record_key='import:row-001'")).rows[0];
  assert.equal((await req(route+'reviews',{claim_id:imported.claim_id,decision:'accept',rationale:'Self review'},analyst)).status,403);
  assert.equal((await req(route+'reviews',{claim_id:imported.claim_id,decision:'accept',rationale:'Independent review'},reviewer)).status,201);ok('self review prevented; independent review allowed');
  assert.equal((await req(route+'sources',undefined,analyst)).status,200);assert.equal((await req(route+'sources')).status,401);ok('source diagnostics restricted to assigned analyst');
  const retryPreview=await req(route+'imports/preview',{csv},analyst);
  const retry=await req(route+`imports/${retryPreview.data.job_id}/commit`,{},analyst);assert.equal(retry.data.duplicates,1);ok('reimport of the same source observation does not create new evidence');
  const badBatch='record_key,entity_key,variable_key,value,observed_at,scope_key,unit_key\nrollback-row,shelter-a,capacity_remaining,8,2026-10-14T07:00:00Z,,count\nrow-001,shelter-a,capacity_remaining,13,2026-10-14T07:00:00Z,,count';
  const conflicting=await req(route+'imports/preview',{csv:badBatch},analyst);
  assert.equal((await req(route+`imports/${conflicting.data.job_id}/commit`,{},analyst)).status,409);
  assert.equal((await owner.query("SELECT record_id FROM core.records WHERE logical_record_key='import:rollback-row'")).rowCount,0);
  assert.equal((await owner.query('SELECT status FROM workspace.import_jobs WHERE job_id=$1',[conflicting.data.job_id])).rows[0].status,'preview');ok('a conflicting import rolls back all evidence and leaves its job uncommitted');
  assert.equal((await req(route+'checks',undefined,responder)).status,200);
  assert.equal((await req(route+'checks')).status,401);
  assert.equal((await req(route+'checks',undefined,analyst)).status,403);ok('assigned-check reads require the scoped responder identity');
  await owner.query(`INSERT INTO ref.variables(variable_key,display_name,value_kind,allowed_values)
    VALUES('surface_condition','Surface condition from registry','categorical',ARRAY['dry','wet'])`);
  await owner.query(`INSERT INTO analysis.inventory_members(inventory_id,entity_id,variable_key)
    SELECT inventory_id,entity_id,'surface_condition' FROM analysis.coverage_inventories CROSS JOIN core.entities
    WHERE inventory_key='workspace-demo-coverage' AND entity_key='road-r12'`);
  const updatedBoot=await req('/api/bootstrap');
  assert.equal(updatedBoot.data.variables.find(v=>v.variable_key==='surface_condition').display_name,'Surface condition from registry');
  const configured=await req(route+'overview');
  assert(configured.data.submission_fields.some(f=>f.entity_key==='road-r12'&&f.variable_key==='surface_condition'));
  const registryObservation={...input,client_id:'registry-variable',variable_key:'surface_condition',value:'wet'};
  assert.equal((await req(route+'observations',registryObservation)).status,201);
  await owner.query("DELETE FROM analysis.inventory_members WHERE variable_key='surface_condition'");
  assert.equal((await req(route+'observations',{...registryObservation,client_id:'disabled-variable'})).status,400);ok('new DB-configured properties work without code changes; removing their inventory mapping blocks submissions');
  await owner.query("INSERT INTO core.incidents(incident_key,name,hazard_type,data_mode,visibility) VALUES('empty-incident','Empty registered incident','flood','live','public')");
  const empty=await req('/api/incidents/empty-incident/overview');
  assert.equal(empty.status,200);assert.deepEqual(empty.data.cards,[]);assert.deepEqual(empty.data.entities,[]);assert.deepEqual(empty.data.submission_fields,[]);assert.deepEqual(empty.data.channels,[]);
  ok('an empty database-backed incident returns empty collections, never demo fallback data');

  // ---- public features, against the same database ----
  await owner.query("UPDATE ops.clock SET fixed_at='2026-10-14T08:30:00Z'");
  const pub='/api/incidents/demo-flood-01/';
  const view=await req(pub+'public');assert.equal(view.status,200,JSON.stringify(view.data));
  const roadItem=view.data.items.find(i=>i.entity_key==='road-r12'&&i.variable_key==='accessibility');
  assert.equal(roadItem.value,'blocked');assert.equal(roadItem.observed_end,'2026-10-14T07:20:00.000Z');assert(view.data.places.some(p=>p.entity_key==='shelter-a'&&p.geometry));
  assert.equal(view.data.features.ai.connected,false);assert.equal((await req('/api/incidents/private-incident/public')).status,404);
  ok('public view is built from the database, hides restricted incidents, and reports that AI is not connected');
  const ch=await req(pub+'changes?since=2026-10-14T07:00:00Z');assert.equal(ch.status,200,JSON.stringify(ch.data));
  const roadChange=ch.data.changes.find(c=>c.entity_key==='road-r12'&&c.variable_key==='accessibility');
  assert.equal(roadChange.kind,'changed');assert.equal(roadChange.was,'open');assert.equal(roadChange.now,'blocked');assert.match(ch.data.headline,/^Since 07:00 UTC/);
  assert.equal((await req(pub+'changes?since=2030-01-01T00:00:00Z')).status,400);assert.equal((await req(pub+'changes')).status,400);
  ok('whatChangedSince rebuilds what was known at the earlier time (the later observation does not leak backwards)');
  const card=await req(pub+'cards',{entity_keys:['road-r12','shelter-a']});assert.equal(card.status,201,JSON.stringify(card.data));
  assert.match(card.data.code,/^FF-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);assert.equal(card.data.as_of,'2026-10-14T08:30:00.000Z');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM workspace.share_cards')).rows[0].n,1);
  const svg=await fetch(base+card.data.image_url.replace(base,''));assert.equal(svg.status,200);assert.match(svg.headers.get('content-type'),/image\/svg\+xml/);
  const svgText=await svg.text();assert.match(svgText,/As of 08:30 UTC/);assert(svgText.includes(card.data.code));assert(!/<script/i.test(svgText));
  assert.equal((await req('/api/cards/'+card.data.code)).data.status.state,'unchanged');assert.equal((await req('/api/cards/FF-AAAAAAAA')).status,404);
  assert.equal((await req(pub+'cards',{entity_keys:['nope-1']})).status,400);assert.equal((await req(pub+'cards',{entity_keys:Array.from({length:13},(_,i)=>`k${i}`)})).status,400);
  assert.equal((await fetch(base+'/c/'+card.data.code)).status,200);ok('share card is stored frozen, renders its own as-of time, and is compared with the live state');
  await owner.query("UPDATE ops.clock SET fixed_at='2026-10-14T08:32:00Z'");
  const newer=await req(route+'observations',{client_id:'card-change',entity_key:'road-r12',variable_key:'accessibility',value:'open',observed_at:'2026-10-14T08:31:00Z',scope_key:'direction=eastbound;section=bridge approach'});assert.equal(newer.status,201);
  await owner.query("UPDATE ops.clock SET fixed_at='2026-10-14T08:33:00Z'");
  assert.equal((await req(route+'reviews',{claim_id:newer.data.claim_id,decision:'accept',rationale:'Confirmed'},analyst)).status,201);
  const later=await req('/api/cards/'+card.data.code);assert.equal(later.data.status.state,'changed');
  assert.match(later.data.status.headline,/^This is our 08:30 UTC card\. 1 of \d+ items? has changed since\./);
  const own=await req(pub+'rumor-check',{text:`Forwarded: see ${card.data.code.toLowerCase()} everything is fine`});
  assert.equal(own.status,200);assert.equal(own.data.extraction,'card');assert.equal(own.data.own_card.state,'changed');assert.match(own.data.headline,/08:30 UTC card/);
  ok('rumorCheck recognises our own old card in forwarded text and says what changed since');
  const claim=await req(pub+'rumor-check',{text:'Road R12 (fictional) is blocked since morning. Shelter A (fictional) is full.'});
  assert.equal(claim.status,200,JSON.stringify(claim.data));assert.equal(claim.data.extraction,'rules');
  assert(claim.data.claims.length>=1);for(const c of claim.data.claims)assert(!/\b(true|false|fake|hoax)\b/i.test(c.explanation));
  assert.equal((await req(pub+'rumor-check',{image:{mime:'image/png',data:'AAAA'}})).status,422);assert.equal((await req(pub+'rumor-check',{})).status,400);
  ok('rumorCheck compares claims to evidence without ruling true/false, and refuses screenshots when AI is off');
  const why=await req(pub+'explain',{entity_key:'road-r12',variable_key:'accessibility',scope_key:roadItem.scope_key});
  assert.equal(why.status,200,JSON.stringify(why.data));assert.equal(why.data.mode,'template');assert.match(why.data.text,/\[1\]/);assert(why.data.facts.length>=3);
  assert.equal((await req(pub+'explain',{entity_key:'nope',variable_key:'accessibility'})).status,404);
  const brief=await req(pub+'brief',{places:['road-r12'],since:'2026-10-14T07:00:00Z'});assert.equal(brief.status,200);assert.match(brief.data.text,/road|Road/i);
  const ask=await req(pub+'ask',{question:'What is the status of Shelter A (fictional)?'});assert.equal(ask.status,200);assert.equal(ask.data.mode,'rules');assert.match(ask.data.answer,/Shelter A/);
  // bug #136: four different questions used to return the same generic attention list. Against the real data, each must now be answered by its own lookup.
  const asked=async q=>(await req(pub+'ask',{question:q})).data;
  const shelterQ=await asked('Where is the nearest public shelter?'),riverQ=await asked('What is the latest river trend?');
  const conflictQ=await asked('Which reports conflict about whether Road R12 is open or blocked?'),otherQ=await asked('Is the parliament wearing Jones?');
  assert.deepEqual(shelterQ.calls,['list_places']);assert(shelterQ.lines.some(l=>/do not know where you are/.test(l)));assert(shelterQ.lines.some(l=>/Shelter A/.test(l)));assert(!shelterQ.lines.some(l=>/River gauge|Road R12/.test(l)));
  assert.deepEqual(riverQ.calls,['list_places']);assert(riverQ.lines.some(l=>/River gauge 1/.test(l)));assert(!riverQ.lines.some(l=>/Shelter A|Road R12/.test(l)));
  assert.deepEqual(conflictQ.calls,['compare_reports']);assert(conflictQ.lines.some(l=>/Road R12/.test(l)&&/(versus|no reports that disagree)/.test(l)));assert(!conflictQ.lines.some(l=>/Shelter A|River gauge/.test(l)));
  assert.equal(otherQ.unsupported,true);assert.deepEqual(otherQ.calls,[]);assert.deepEqual(otherQ.lines,[]);assert.match(otherQ.answer,/cannot answer that from the evidence/);assert(otherQ.suggestions.length>=4);
  assert.equal(new Set([shelterQ,riverQ,conflictQ,otherQ].map(r=>r.answer)).size,4);ok('Ask answers shelter, river, conflict and unsupported questions differently, and says so when it cannot answer');
  ok('explainWhy, briefMe and ask answer from evidence with no model connected');
  const sil=await req(pub+'silence');assert.equal(sil.status,200);assert(Array.isArray(sil.data.silent)&&Array.isArray(sil.data.feeds));
  assert(sil.data.silent.some(s=>s.cause==='never_reported'));ok('silenceCard lists never-reported properties and names the cause');
  await owner.query(`INSERT INTO core.entities(entity_key,entity_type,name,data_mode,geom,geometry_basis)
    VALUES('zone-test','evacuation_zone','Test village','synthetic',ST_SetSRID(ST_Buffer(ST_MakePoint(91.698,26.198),0.002),4326),'prepared_demo_asset')`);
  await owner.query("INSERT INTO core.entity_incidents(entity_id,incident_id) SELECT e.entity_id,i.incident_id FROM core.entities e,core.incidents i WHERE e.entity_key='zone-test' AND i.incident_key='demo-flood-01'");
  const opts=await req(pub+'routes');assert(opts.data.options.from.some(z=>z.entity_key==='zone-test')&&opts.data.options.to.some(s=>s.entity_key==='shelter-a'));
  const routed=await req(pub+'routes?from=zone-test&to=shelter-a');assert.equal(routed.status,200,JSON.stringify(routed.data));
  assert.equal(routed.data.method,'corridor');assert(routed.data.segments.some(s=>s.entity_key==='road-r12'));
  assert(routed.data.lines.some(l=>/relies on a road report/.test(l)));assert(!/\bsafe\b/i.test(routed.data.lines.join(' ')));
  assert.equal((await req(pub+'routes?from=zone-test&to=zone-test')).status,404);ok('routeShelfLife lists tracked roads with the age of their newest evidence and never says safe');
  assert.equal((await fetch(base+pub+'cards',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM workspace.ai_usage')).rows[0].n,0);ok('public writes are same-origin only and no AI usage is logged when no model is connected');
  // ---- the engine loop: evidence picture -> tasks -> field observation -> review -> resolution ----
  const { runTasks } = await import('../engine/run.js');
  assert.equal((await req(route+'tasks')).status,401);
  const first=await runTasks(owner,'demo-flood-01');
  assert(first.created>0,JSON.stringify(first));
  assert.equal((await runTasks(owner,'demo-flood-01')).created,0);ok('the engine creates tasks from the evidence picture and a second run creates none');
  const taskList=await req(route+'tasks',undefined,analyst);assert.equal(taskList.status,200,JSON.stringify(taskList.data));
  taskList.tasks=taskList.data.tasks;assert(Object.keys(taskList.data.reasons).includes('NO_OBSERVATION'));
  assert(taskList.tasks.every(t=>t.status==='assigned'&&t.assigned_role==='responder'&&t.priority_policy==='signal-rules-v1'&&t.reason_codes.length>0));
  assert.deepEqual(taskList.tasks.map(t=>t.priority_rank),taskList.tasks.map((_,i)=>i+1));
  const assignedChecks=await req(route+'checks',undefined,responder);assert.equal(assignedChecks.status,200);assert.equal(assignedChecks.data.length,taskList.tasks.length);
  assert.equal((await req(route+'tasks',undefined,responder)).data.tasks.length,taskList.tasks.length);ok('analysts and responders see the same ranked tasks; each states its reason codes and policy');
  const target=taskList.tasks.find(t=>t.variable_key==='accessibility');assert(target,'a road task exists');
  const resolveInput=claim=>({task_id:target.task_id,claim_ids:[claim],rationale:'Field check confirms the current state.'});
  assert.equal((await req(route+'tasks/resolve',resolveInput(1))).status,401);
  assert.equal((await req(route+'tasks/resolve',resolveInput(1),responder)).status,403);ok('only an analyst may record a task resolution');
  const clockNow=(await owner.query('SELECT ops.server_now() AS now')).rows[0].now.toISOString();
  const answer=await req(route+'observations',{client_id:'task-answer-001',entity_key:target.entity_key,variable_key:'accessibility',value:'open',observed_at:clockNow,scope_key:'',note:'Checked on site'},responder);
  assert.equal(answer.status,201,JSON.stringify(answer.data));
  const moved=await runTasks(owner,'demo-flood-01');assert(moved.advanced>=1,JSON.stringify(moved));
  assert.equal((await owner.query('SELECT status FROM analysis.verification_tasks WHERE task_id=$1',[target.task_id])).rows[0].status,'submitted');ok('a field observation made after the task was raised moves it to submitted');
  const early=await req(route+'tasks/resolve',resolveInput(answer.data.claim_id),analyst);assert.equal(early.status,409,JSON.stringify(early.data));ok('a task cannot be closed with a report that has not been reviewed');
  assert.equal((await req(route+'reviews',{claim_id:answer.data.claim_id,decision:'accept',rationale:'Verified on site'},analyst)).status,201);
  assert.equal((await owner.query('SELECT status FROM analysis.verification_tasks WHERE task_id=$1',[target.task_id])).rows[0].status,'submitted');
  await runTasks(owner,'demo-flood-01');
  assert.equal((await owner.query('SELECT status FROM analysis.verification_tasks WHERE task_id=$1',[target.task_id])).rows[0].status,'reviewed');ok('an accepted answer moves the task to reviewed');
  const wrong=(await owner.query("SELECT c.claim_id FROM analysis.claims c WHERE c.variable_key<>'accessibility' LIMIT 1")).rows[0];
  assert.equal((await req(route+'tasks/resolve',resolveInput(wrong.claim_id),analyst)).status,400);ok('evidence about another property cannot close a task');
  const closed=await req(route+'tasks/resolve',resolveInput(answer.data.claim_id),analyst);assert.equal(closed.status,201,JSON.stringify(closed.data));assert.equal(closed.data.pending_engine,true);
  assert.equal((await owner.query('SELECT status FROM analysis.verification_tasks WHERE task_id=$1',[target.task_id])).rows[0].status,'reviewed');
  const finished=await runTasks(owner,'demo-flood-01');assert.equal(finished.resolved,1,JSON.stringify(finished));
  const row=(await owner.query('SELECT t.status,r.resolution_kind FROM analysis.verification_tasks t JOIN analysis.task_resolutions r USING(task_id) WHERE t.task_id=$1',[target.task_id])).rows[0];
  assert.deepEqual({...row},{status:'resolved',resolution_kind:'evidence'});ok('an analyst resolution is recorded, and the engine then closes the task through the schema path');
  assert.equal((await req(route+'tasks',undefined,responder)).data.tasks.some(t=>t.task_id===target.task_id),false);
  assert((await req(route+'tasks',undefined,analyst)).data.tasks.some(t=>t.task_id===target.task_id&&t.status==='resolved'));ok('a resolved task leaves the responder list and stays visible to analysts');
  await assert.rejects(db.transaction('review',c=>c.query("UPDATE analysis.verification_tasks SET status='cancelled' WHERE task_id<>$1",[target.task_id])),/permission denied/);
  await assert.rejects(db.transaction('read',c=>c.query("INSERT INTO analysis.verification_tasks(task_key,dedupe_key,entity_id,variable_key,run_mode,required_observation,priority_policy) SELECT 'x','x',entity_id,'accessibility','synthetic_scenario','x','x' FROM core.entities LIMIT 1")),/permission denied/);ok('the web logins cannot create or close tasks themselves; only the engine role can');
  const graphCoverage=(await owner.query(`SELECT count(*)::integer AS total,
    count(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM analysis.nodes claim_node
      JOIN analysis.relations relation ON relation.from_node_id=claim_node.node_id
      JOIN analysis.nodes entity_node ON entity_node.node_id=relation.to_node_id
      WHERE claim_node.claim_id=claim.claim_id AND entity_node.entity_id=claim.entity_id
        AND relation.relation_type='ABOUT' AND relation.method='database:claim-entity-v1'
    ))::integer AS missing FROM analysis.claims claim`)).rows[0];
  assert(graphCoverage.total>0);assert.equal(graphCoverage.missing,0);ok('backfilled and newly inserted claims have provenance links in the graph');
  console.log(`Integration checks passed: ${checks}`);
  if(process.env.APP_BROWSER_TEST==='1') {
    console.log(`Disposable browser test workspace: ${base}`);
    console.log('Press Enter on stdin to finish and remove the disposable database.');
    await new Promise(resolve=>{process.once('SIGINT',resolve);process.stdin.once('data',resolve);setTimeout(resolve,600000).unref();});
  }
} finally {
  if(server)await new Promise(resolve=>server.close(resolve));
  if(db)await db.close();if(owner)await owner.end();
  await admin.query(`DROP DATABASE IF EXISTS ${scratch} WITH (FORCE)`);
  for(const role of roles)await admin.query(`DROP ROLE ${role}`);
  await admin.end();
  if(dir) {
    const relative=path.relative(path.resolve('db/.tmp'),path.resolve(dir));
    if(!relative || relative.startsWith('..') || path.isAbsolute(relative))throw new Error('Refusing to remove a path outside the disposable test directory.');
    await rm(dir,{recursive:true,force:true});
  }
}
