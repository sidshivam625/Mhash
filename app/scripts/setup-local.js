// Explicit local provisioning only. The running app never uses the owner credential.
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
const env=Object.fromEntries((await readFile('.env','utf8')).split(/\r?\n/).filter(l=>l && !l.startsWith('#')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1).replace(/^['"]|['"]$/g,'')];}));
const host='127.0.0.1',port=env.FT_DB_PORT??'55432',name=env.FT_DB_NAME??'fftrust';
try { await readFile('.env.app.local'); throw new Error('.env.app.local already exists. Keep its credentials; provisioning will not overwrite it.'); }
catch(error) { if(error.code!=='ENOENT') throw error; }
const owner=new pg.Client({host,port,database:name,user:env.FT_DB_OWNER??'ft_owner',password:env.FT_DB_PASSWORD});
await owner.connect();
const values={};
try {
  const result=await owner.query("SELECT value FROM ops.meta WHERE key='db_profile'");
  if(result.rows[0]?.value!=='dev') throw new Error('Local provisioning requires the dev database profile.');
  await owner.query('BEGIN');
  for(const [kind,group] of Object.entries({READ:'ft_analyst',INGEST:'ft_collector',REVIEW:'ft_api'})) {
    const user=`ft_workspace_${kind.toLowerCase()}`,password=randomBytes(32).toString('hex');
    const exists=await owner.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[user]);
    if(exists.rowCount) throw new Error(`${user} already exists. Provision service credentials explicitly rather than rotating an existing login.`);
    // All interpolated identifiers are fixed constants; passwords are locally generated hex.
    await owner.query(`CREATE ROLE ${user} LOGIN PASSWORD '${password}' IN ROLE ${group}`);
    values[`APP_${kind}_DATABASE_URL`]=`postgresql://${user}:${password}@${host}:${port}/${name}`;
  }
  const incidents=(await owner.query(`SELECT DISTINCT i.incident_key FROM core.incidents i
    JOIN workspace.incident_channels w USING(incident_id) WHERE i.visibility='public' AND i.data_mode<>'archive'
    ORDER BY i.incident_key`)).rows.map(i=>i.incident_key);
  const accounts=[];
  for(const [role,actorRole]of [['analyst','reviewer'],['responder','responder']]) {
    const actor=(await owner.query(`SELECT actor_key,display_name FROM ops.actors
      WHERE role_key=$1 AND active AND kind='human' ORDER BY actor_id LIMIT 1`,[actorRole])).rows[0];
    if(!actor)throw new Error(`Register a human ${actorRole} actor in the database before local provisioning.`);
    accounts.push({role,name:actor.display_name??actor.actor_key,actor_key:actor.actor_key,incidents,token:randomBytes(24).toString('hex')});
  }
  values.APP_ACCOUNTS=JSON.stringify(accounts);
  values.APP_DATA_DIR='.data';
  await writeFile('.env.app.local',Object.entries(values).map(([k,v])=>`${k}=${v}`).join('\n')+'\n',{flag:'wx',mode:0o600});
  await owner.query('COMMIT');
  console.log('Local service credentials saved to ignored .env.app.local. Use the account token values there to sign in.');
} catch(error) { await owner.query('ROLLBACK');throw error; }
finally { await owner.end(); }
