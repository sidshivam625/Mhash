// Resumable Vertex evidence indexer. Uses the collector credential, never the web application's read credential.
// node --env-file-if-exists=.env --env-file-if-exists=.env.app.local app/scripts/index-evidence.js --incident demo-flood-01 --limit 100
// Add --watch to keep indexing new committed passages for this incident.
import pg from 'pg';
import { loadConfig } from '../config.js';
import { createAi } from '../ai/index.js';

const args=process.argv.slice(2);
const option=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1];};
const positional=args.filter(x=>!x.startsWith('--'));
const incident=option('--incident',positional[0]??'demo-flood-01');
const limit=Number(option('--limit',positional[1]??'100'));
const delayMs=Number(option('--delay-ms','11000'));
const dryRun=args.includes('--dry-run');
const includeLive=args.includes('--include-live');
const watch=args.includes('--watch');
const pollMs=Number(option('--poll-ms','30000'));
if(!/^[a-z0-9_.:-]+$/.test(incident) || !Number.isSafeInteger(limit) || limit<1 || limit>1000
  || !Number.isSafeInteger(delayMs) || delayMs<0 || delayMs>120000
  || !Number.isSafeInteger(pollMs) || pollMs<1000 || pollMs>3600000)
  throw new Error('Use a valid incident, limit 1–1000, delay 0–120000 ms, and poll interval 1000–3600000 ms.');
if(watch && !args.includes('--incident')) throw new Error('--watch requires an explicit --incident.');
if(watch && dryRun) throw new Error('--watch and --dry-run cannot be combined.');
const cfg=loadConfig();
if(cfg.ai.provider!=='vertex') throw new Error('Set AI_PROVIDER=vertex and GOOGLE_CLOUD_PROJECT for Vertex indexing.');
if(includeLive && !cfg.ai.sendUserContent) throw new Error('--include-live requires AI_SEND_USER_CONTENT=true.');
const url=process.env.APP_INGEST_DATABASE_URL;
if(!url) throw new Error('APP_INGEST_DATABASE_URL is required. Run local setup or configure a collector credential.');
const pool=new pg.Pool({connectionString:url,statement_timeout:15000,max:2});
let stopping=false;
let wakeSleep;
if(watch) {
  const stop=()=>{stopping=true;wakeSleep?.();};
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}
const sleep=ms=>new Promise(resolve=>{
  const timer=setTimeout(()=>{wakeSleep=undefined;resolve();},ms);
  wakeSleep=()=>{clearTimeout(timer);wakeSleep=undefined;resolve();};
});
const model=cfg.ai.models.embedding;
const pending=()=>pool.query(`SELECT p.claim_id,p.passage,p.text_hash,p.passage_kind
  FROM analysis.search_passages p JOIN analysis.claims c USING(claim_id)
  JOIN core.entity_incidents ei ON ei.entity_id=c.entity_id
  JOIN core.incidents i ON i.incident_id=ei.incident_id
  LEFT JOIN analysis.passage_embeddings pe ON pe.claim_id=p.claim_id AND pe.model_id=$2 AND pe.text_hash=p.text_hash
  WHERE i.incident_key=$1 AND pe.claim_id IS NULL
  ORDER BY (p.passage_kind='structured_summary'),p.claim_id DESC LIMIT $3`,[incident,model,limit]);
const save=async(row,embedding)=>pool.query(`INSERT INTO analysis.passage_embeddings(claim_id,model_id,text_hash,dimensions,embedding)
  VALUES($1,$2,$3,$4,$5) ON CONFLICT(claim_id,model_id) DO UPDATE SET
  text_hash=EXCLUDED.text_hash,dimensions=EXCLUDED.dimensions,embedding=EXCLUDED.embedding,indexed_at=ops.server_now()`,
  [row.claim_id,model,row.text_hash,embedding.length,embedding]);
try {
  const meta=(await pool.query(`SELECT i.data_mode FROM core.incidents i WHERE i.incident_key=$1`,[incident])).rows[0];
  if(!meta) throw new Error('Incident not found.');
  if(meta.data_mode!=='synthetic' && !includeLive) throw new Error('Non-synthetic evidence requires --include-live and AI_SEND_USER_CONTENT=true.');
  if(dryRun) {
    const rows=(await pending()).rows;
    console.log(JSON.stringify({incident,model,dimensions:cfg.ai.embeddingDimensions,pending:rows.length,dry_run:true}));
  } else {
    const ai=createAi(cfg);
    let retryMs=pollMs;
    do {
      try {
        const started=Date.now(),rows=(await pending()).rows;
        let indexed=0,characters=0;
        for(const row of rows) {
          if(stopping) break;
          if(indexed && delayMs) await sleep(delayMs);
          if(stopping) break;
          const out=await ai.embed({text:row.passage,taskType:'RETRIEVAL_DOCUMENT',ip:'evidence-indexer',feature:'evidence_index'});
          await save(row,out.value);
          indexed++;characters+=row.passage.length;
        }
        if(indexed || !watch) console.log(JSON.stringify({incident,model,dimensions:cfg.ai.embeddingDimensions,indexed,characters,elapsed_ms:Date.now()-started}));
        retryMs=pollMs;
        if(!watch || stopping) break;
        await sleep(rows.length===limit ? Math.min(pollMs,1000) : pollMs);
      } catch(error) {
        console.error(`Evidence indexing attempt failed for ${incident}. Reason: ${error.reason??error.code??'unavailable'}. Saved embeddings will be skipped on retry.`);
        if(!watch || stopping) {process.exitCode=1;break;}
        await sleep(retryMs);
        retryMs=Math.min(retryMs*2,300000);
      }
    } while(!stopping);
  }
} finally {await pool.end();}
