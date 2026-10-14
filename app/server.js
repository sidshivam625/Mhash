import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { database, dbError } from './db.js';
import { Workspace } from './service.js';
import { HttpError, fail, object, str } from './validation.js';

const publicDir=new URL('./public/',import.meta.url);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
const secureEqual=(a,b)=>{ const x=Buffer.from(a),y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); };

export function createApp({workspace,accounts=[],origin,secureCookies=false}) {
  const sessions=new Map(),limits=new Map();
  let baseOrigin=origin;
  function limit(req,key,max) {
    const now=Date.now();
    for(const [k,v] of limits) if(v.until<now) limits.delete(k);
    const id=`${req.socket.remoteAddress}:${key}`,entry=limits.get(id)??{count:0,until:now+60000};
    entry.count++; limits.set(id,entry);
    if(entry.count>max) fail('Too many requests. Try again in a minute.',429);
  }
  function userOf(req) {
    const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('ff_session='))?.slice(11);
    const session=sessions.get(token);
    if(!session || session.expires<Date.now()) { if(token)sessions.delete(token); return null; }
    return session.account;
  }
  async function body(req) {
    if(req.headers['content-type']?.split(';')[0]!=='application/json') fail('Use application/json.',415);
    let size=0; const chunks=[];
    for await(const chunk of req) { size+=chunk.length; if(size>300*1024) fail('Request exceeds 300 KiB.',413); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('Invalid JSON.'); }
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Cache-Control','no-store');
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    try {
      const url=new URL(req.url,'http://localhost'),user=userOf(req);
      if(!['GET','POST'].includes(req.method)) fail('Method not allowed.',405);
      if(req.method==='POST') {
        if(req.headers.origin!==baseOrigin) fail('Request origin is not allowed.',403);
        limit(req,'write',40);
      }
      if(url.pathname==='/api/session' && req.method==='GET') return send(200,{user:user?{role:user.role,name:user.name,incidents:user.incidents}:null});
      if(url.pathname==='/api/session' && req.method==='POST') {
        limit(req,'login',10); const input=object(await body(req),['token'],['token']);
        const token=str(input.token,'Access key',200),account=accounts.find(a=>secureEqual(a.token,token));
        if(!account) fail('Access key not recognized.',401);
        for(const [k,s] of sessions) if(s.expires<Date.now()) sessions.delete(k);
        if(sessions.size>=1000) fail('Too many active sessions.',503);
        const session=randomBytes(32).toString('hex'); sessions.set(session,{account,expires:Date.now()+8*3600000});
        res.setHeader('Set-Cookie',`ff_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secureCookies?'; Secure':''}`);
        return send(200,{user:{role:account.role,name:account.name,incidents:account.incidents}});
      }
      if(url.pathname==='/api/logout' && req.method==='POST') {
        const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('ff_session='))?.slice(11);
        sessions.delete(token);res.setHeader('Set-Cookie','ff_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(200,{ok:true});
      }
      if(url.pathname==='/api/bootstrap' && req.method==='GET') return send(200,await workspace.bootstrap(user));
      const match=url.pathname.match(/^\/api\/incidents\/([a-z0-9_.:-]+)\/(overview|observations|imports\/preview|imports\/([0-9a-f-]+)\/commit|reviews|sources|checks)$/);
      if(match) {
        const [,key,action,job]=match;
        if(req.method==='GET' && action==='overview') {
          for(const param of url.searchParams.keys()) if(param!=='as_of') fail('Unsupported query parameter.');
          return send(200,await workspace.overview(key,url.searchParams.get('as_of'),user));
        }
        if(req.method==='GET' && action==='sources') return send(200,await workspace.sources(key,user));
        if(req.method==='GET' && action==='checks') return send(200,await workspace.checks(key,user));
        if(req.method==='POST' && action==='observations') return send(201,await workspace.submit(key,await body(req),user));
        if(req.method==='POST' && action==='imports/preview') return send(201,await workspace.preview(key,await body(req),user));
        if(req.method==='POST' && job) { object(await body(req),[]);return send(200,await workspace.commit(key,job,user)); }
        if(req.method==='POST' && action==='reviews') return send(201,await workspace.review(key,await body(req),user));
        fail('Method not allowed.',405);
      }
      if(req.method==='GET' && ['/','/app.js','/styles.css'].includes(url.pathname)) {
        const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
        const extension=name.slice(name.lastIndexOf('.'));res.writeHead(200,{'Content-Type':types[extension]});
        return res.end(await readFile(new URL(name,publicDir)));
      }
      fail('Not found.',404);
    } catch(error) {
      const clean=error instanceof HttpError?error:dbError(error);
      if(!(error instanceof HttpError)) console.error('Request failed:',error.code??error.name);
      if(!res.headersSent) send(clean.status,{error:clean.message}); else res.end();
    }
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  server.on('listening',()=>{baseOrigin??=`http://127.0.0.1:${server.address().port}`;});
  return server;
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const db=database(),port=Number(process.env.PORT??3000);
  const accounts=JSON.parse(process.env.APP_ACCOUNTS??'[]');
  for(const a of accounts) {
    if(!['analyst','responder'].includes(a.role) || !Array.isArray(a.incidents) || !a.actor_key || typeof a.token!=='string' || a.token.length<24) throw new Error('Invalid APP_ACCOUNTS configuration.');
  }
  const workspace=new Workspace(db,{dataDir:process.env.APP_DATA_DIR??'.data'});
  const server=createApp({workspace,accounts,origin:process.env.APP_ORIGIN,secureCookies:process.env.APP_SECURE_COOKIES==='true'});
  server.listen(port,'127.0.0.1',()=>console.log(`FeelFree workspace: http://127.0.0.1:${port}`));
  const shutdown=()=>server.close(()=>db.close().then(()=>process.exit(0)));
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
}
