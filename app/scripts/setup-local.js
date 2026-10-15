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
  values.APP_DATA_DIR='.data';
  await writeFile('.env.app.local',Object.entries(values).map(([k,v])=>`${k}=${v}`).join('\n')+'\n',{flag:'wx',mode:0o600});
  await owner.query('COMMIT');
  console.log('Local service credentials saved to ignored .env.app.local.');
  console.log('For the staff screens locally, add AUTH_MODE=demo to .env (role buttons, no sign-in, never on a public server), or set up Google sign-in: docs/google-sign-in.md.');
} catch(error) { await owner.query('ROLLBACK');throw error; }
finally { await owner.end(); }
