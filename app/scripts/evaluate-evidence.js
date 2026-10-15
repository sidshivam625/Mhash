// Evaluate against owner-only labels. No label is sent to the search service or Vertex.
import pg from 'pg';
import { performance } from 'node:perf_hooks';
import { database } from '../db.js';
import { Workspace } from '../service.js';
import { loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';

const hybrid=process.argv.includes('--hybrid');
const incident=process.argv.find(x=>x.startsWith('--incident='))?.slice(11)??'demo-flood-01';
const owner=new pg.Client({host:'127.0.0.1',port:Number(process.env.FT_DB_PORT??55432),
  database:process.env.FT_DB_NAME??'fftrust',user:process.env.FT_DB_OWNER??'ft_owner',password:process.env.FT_DB_PASSWORD});
const db=database(),cfg=loadConfig(),workspace=new Workspace(db,{ai:hybrid?createAi(cfg):null});
const user={role:'analyst',incidents:[incident]};
await owner.connect();
try {
  const queries=(await owner.query('SELECT query_key,query_text,expected_record_keys FROM sim.search_query_labels WHERE incident_key=$1 ORDER BY query_key',[incident])).rows;
  const pairs=(await owner.query('SELECT record_a_key,record_b_key,expected_relation FROM sim.search_pair_labels WHERE incident_key=$1 ORDER BY record_a_key,record_b_key',[incident])).rows;
  const recordIds=(await owner.query(`SELECT r.logical_record_key,r.record_id,c.claim_id FROM core.records r
    JOIN analysis.claims c USING(record_id) WHERE r.logical_record_key LIKE 'evidence-%'`)).rows;
  const byKey=new Map(recordIds.map(r=>[r.logical_record_key,{record_id:Number(r.record_id),claim_id:Number(r.claim_id)}]));
  const results=[];
  for(const label of queries) {
    const started=performance.now();
    const response=await workspace.evidenceSearch(incident,{query:label.query_text,includeMeaning:hybrid},user);
    const elapsed=Math.round(performance.now()-started);
    const expected=label.expected_record_keys.map(key=>byKey.get(key)?.record_id).filter(Boolean);
    const top=response.rows.slice(0,5).map(row=>row.record_id);
    results.push({query:label.query_key,hit_at_5:expected.length?expected.some(id=>top.includes(id)):top.length===0,
      recall_at_5:expected.length?expected.filter(id=>top.includes(id)).length/expected.length:null,
      negative_clear:expected.length===0?top.length===0:null,
      meaning_only_at_5:response.rows.slice(0,5).filter(row=>row.matched_by?.includes('semantic')
        && !row.matched_by.includes('lexical') && !row.matched_by.includes('provenance')).length,
      latency_ms:elapsed,semantic_state:response.semantic_state});
  }
  const pairResults=[];
  for(const label of pairs) {
    const left=byKey.get(label.record_a_key)?.claim_id,right=byKey.get(label.record_b_key)?.claim_id;
    if(!left||!right) throw new Error(`Missing labeled pair: ${label.record_a_key}, ${label.record_b_key}`);
    const result=await workspace.evidenceCompare(incident,{left,right},user);
    const expected={close_copy:'compatible',paraphrase_copy:'compatible',translation_copy:'compatible',
      independent_conflict:'direct_contradiction',state_change:'possible_state_change',different_scope:'spatial_mismatch'}[label.expected_relation];
    pairResults.push({relation:label.expected_relation,expected,actual:result.comparison.classification,
      correct:expected===result.comparison.classification,
      shared_origin_claimed:!!result.comparison.provenance});
  }
  const original=byKey.get('evidence-alert-original')?.claim_id;
  const related=original?await workspace.evidenceSearch(incident,{similarTo:original},user):{rows:[]};
  const relatedKeys=new Map(recordIds.map(r=>[Number(r.record_id),r.logical_record_key]));
  const copied=['evidence-alert-close-copy','evidence-alert-paraphrase','evidence-alert-hindi'];
  const topRelated=related.rows.slice(0,10).map(row=>relatedKeys.get(row.record_id));
  console.log(JSON.stringify({mode:hybrid?'hybrid':'lexical',queries:results,
    mean_recall_at_5:results.filter(r=>r.recall_at_5!==null).reduce((sum,r)=>sum+r.recall_at_5,0)/results.filter(r=>r.recall_at_5!==null).length,
    pairs:pairResults,related_copy_recall_at_10:copied.filter(key=>topRelated.includes(key)).length/copied.length,
    independent_conflict_marked_shared:related.rows.some(row=>relatedKeys.get(row.record_id)==='evidence-field-conflict'
      && /shared origin/i.test(row.relationship_to_source??''))},null,2));
} finally {await owner.end();await db.close();}
