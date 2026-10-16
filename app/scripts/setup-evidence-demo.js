// Windows-friendly dev setup when Docker's CLI is unavailable. Uses the owner only for migration + fictional fixture.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';

const migration='0094_evidence_search.sql';
const migrationSql=await readFile(new URL(`../../db/migrations/${migration}`,import.meta.url),'utf8');
const fixtureSql=await readFile(new URL('../../db/fixtures/50_evidence_search_demo.sql',import.meta.url),'utf8');
const checksum=createHash('sha256').update(migrationSql).digest('hex');
const c=new pg.Client({host:'127.0.0.1',port:Number(process.env.FT_DB_PORT??55432),
  database:process.env.FT_DB_NAME??'fftrust',user:process.env.FT_DB_OWNER??'ft_owner',password:process.env.FT_DB_PASSWORD});
await c.connect();
try {
  const profile=(await c.query("SELECT value FROM ops.meta WHERE key='db_profile'")).rows[0]?.value;
  if(profile!=='dev') throw new Error('This setup is restricted to the dev database profile.');
  const prior=(await c.query('SELECT sha256 FROM ops.schema_migrations WHERE filename=$1',[migration])).rows[0];
  if(prior && prior.sha256!==checksum) throw new Error('The applied migration checksum differs from the source file.');
  if(!prior) {
    await c.query('BEGIN');
    try {
      await c.query(migrationSql);
      await c.query('INSERT INTO ops.schema_migrations(filename,module,sha256) VALUES($1,$2,$3)',[migration,'evidence_search',checksum]);
      await c.query('COMMIT');
      console.log(`Applied ${migration}.`);
    } catch(error) {await c.query('ROLLBACK');throw error;}
  }
  await c.query('BEGIN');
  try {await c.query(fixtureSql);await c.query('COMMIT');}
  catch(error) {await c.query('ROLLBACK');throw error;}
  const counts=(await c.query(`SELECT
    (SELECT count(*) FROM analysis.search_passages) AS indexed_passages,
    (SELECT count(*) FROM core.records WHERE logical_record_key LIKE 'evidence-%') AS demo_records,
    (SELECT count(*) FROM sim.search_query_labels WHERE incident_key='demo-flood-01') AS labeled_queries`)).rows[0];
  console.log(JSON.stringify(counts));
} finally {await c.end();}
