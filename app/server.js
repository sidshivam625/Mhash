import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { database, dbError } from './db.js';
import { Workspace } from './service.js';
import { HttpError, fail, object, str } from './validation.js';
import { loadConfig } from './config.js';
import { createAi } from './ai/index.js';
import { PublicFeatures } from './features/public.js';
import { Insight } from './features/insight.js';
import { createLiveBridge } from './features/live.js';
import { askText } from './features/ask.js';
import { normalizeCode } from './features/cards.js';
import { createStaticHandler } from './static.js';
import { contentSecurityPolicy } from './csp.js';

const secureEqual=(a,b)=>{ const x=Buffer.from(a),y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); };
const WEB_ROOT=new URL('../frontend/dist/',import.meta.url);
const PUBLIC_GET=/^\/api\/incidents\/([a-z0-9_.:-]+)\/(public|changes|silence|routes)$/;
const PUBLIC_POST=/^\/api\/incidents\/([a-z0-9_.:-]+)\/(cards|explain|brief|rumor-check|ask)$/;

// First stack frame of an unexpected error, so a 503 in the logs points at a line of code.
const errorLocation=error=>error?.stack?.split('\n')[1]?.trim()??'';

export function createApp({workspace,features=null,insight=null,ai=null,cfg=null,accounts=[],origin,secureCookies=false,trustProxy=false,authMode='keys',rates={},webRoot=fileURLToPath(WEB_ROOT)}) {
  // Requests per client per minute. Overridable so tests, which make many requests from one address, are not throttled.
  const rate={write:40,login:10,read:120,ai:20,insight:30,...rates};
  const sessions=new Map(),limits=new Map(),serveWeb=createStaticHandler(webRoot);
  let baseOrigin=origin,live=null;
  // Behind a load balancer the socket address is the balancer's. Only trust X-Forwarded-For when told to.
  const clientIp=req=>(trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress;
  function limit(req,key,max) {
    const now=Date.now();
    for(const [k,v] of limits) if(v.until<now) limits.delete(k);
    const id=`${clientIp(req)}:${key}`,entry=limits.get(id)??{count:0,until:now+60000};
    entry.count++; limits.set(id,entry);
    if(entry.count>max) fail('Too many requests. Try again in a minute.',429);
  }
  function userOf(req) {
    const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('ff_session='))?.slice(11);
    const session=sessions.get(token);
    if(!session || session.expires<Date.now()) { if(token)sessions.delete(token); return null; }
    return session.account;
  }
  async function body(req,max=300*1024) {
    if(req.headers['content-type']?.split(';')[0]!=='application/json') fail('Use application/json.',415);
    let size=0; const chunks=[];
    for await(const chunk of req) { size+=chunk.length; if(size>max) fail(`Request exceeds ${Math.round(max/1024)} KiB.`,413); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('Invalid JSON.'); }
  }
  const lang=url=>url.searchParams.get('lang')||undefined;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Permissions-Policy','microphone=(self), geolocation=(self), camera=()');
    // Some browsers do not treat 'self' as covering WebSockets, which the voice feature needs, so name this host explicitly.
    const host=/^[a-z0-9.:[\]-]+$/i.test(req.headers.host??'')?req.headers.host:'';
    const sockets=host?`ws://${host} wss://${host}`:'';
    res.setHeader('Content-Security-Policy',contentSecurityPolicy({sockets,mapHosts:cfg?.web.mapHosts}));
    res.setHeader('Cache-Control','no-store');
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
    try {
      const url=new URL(req.url,'http://localhost'),user=userOf(req);
      if(!['GET','POST'].includes(req.method)) fail('Method not allowed.',405);
      if(req.method==='POST') {
        if(req.headers.origin!==baseOrigin) fail('Request origin is not allowed.',403);
        limit(req,'write',rate.write);
      }
      if(url.pathname==='/api/session' && req.method==='GET') return send(200,{auth_mode:authMode,user:user?{role:user.role,name:user.name,incidents:user.incidents}:null});
      if(url.pathname==='/api/session' && req.method==='POST') {
        limit(req,'login',rate.login);
        let account;
        if(authMode==='demo') {
          // Demo roles: no key. Anyone who can reach the server can act as an analyst or responder, so this mode is for
          // local development and supervised demos only. Real authentication replaces this block.
          const input=object(await body(req),['role'],['role']);
          if(!['analyst','responder'].includes(input.role)) fail('Choose analyst or responder.');
          account={role:input.role,name:input.role==='analyst'?'Demo analyst':'Demo responder',actor_key:`workspace-${input.role}`,incidents:['*']};
        } else {
          const input=object(await body(req),['token'],['token']);
          const token=str(input.token,'Access key',200);
          account=accounts.find(a=>secureEqual(a.token,token));
          if(!account) fail('Access key not recognized.',401);
        }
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
      if(url.pathname==='/api/bootstrap' && req.method==='GET') return send(200,{...await workspace.bootstrap(user),auth_mode:authMode,...(features?{features:features.features()}:{})});

      // ---- public features: no sign-in, public incidents only, every one rate-limited ----
      if(features) {
        if(url.pathname==='/api/features' && req.method==='GET') return send(200,features.features());
        const card=url.pathname.match(/^\/api\/cards\/(FF-[A-Za-z0-9]{8})(\/image\.svg)?$/i);
        if(card && req.method==='GET') {
          limit(req,'cards-read',rate.read);
          const code=normalizeCode(card[1]); if(!code) fail('Card not found.',404);
          if(card[2]) {
            const svg=await features.cardSvg(code,baseOrigin);
            res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'public, max-age=3600','Content-Security-Policy':"default-src 'none'; style-src 'none'; sandbox"});
            return res.end(svg);
          }
          return send(200,await features.card(code,{lang:lang(url)},clientIp(req)));
        }
        const pg=url.pathname.match(PUBLIC_GET);
        if(pg && req.method==='GET') {
          limit(req,'public-read',rate.read);
          const [,key,action]=pg,ip=clientIp(req),q=name=>url.searchParams.get(name);
          if(action==='public') return send(200,await features.view(key));
          if(action==='changes') return send(200,await features.changes(key,{since:q('since'),places:q('places')?q('places').split(','):undefined,lang:lang(url)},ip));
          if(action==='silence') return send(200,await features.silence(key,{lang:lang(url)},ip));
          if(action==='routes') return send(200,await features.route(key,{from:q('from'),to:q('to'),lang:lang(url)},ip));
        }
        const pp=url.pathname.match(PUBLIC_POST);
        if(pp && req.method==='POST') {
          const [,key,action]=pp,ip=clientIp(req);
          if(action==='cards') { const input=object(await body(req),['entity_keys','language'],['entity_keys']); return send(201,await features.createCard(key,input,ip,baseOrigin)); }
          limit(req,'ai',rate.ai);
          if(action==='explain') return send(200,await features.explain(key,object(await body(req),['entity_key','variable_key','scope_key','lang'],['entity_key','variable_key']),ip));
          if(action==='brief') return send(200,await features.brief(key,object(await body(req),['places','since','lang'],['places']),ip));
          if(action==='rumor-check') return send(200,await features.rumorCheck(key,object(await body(req,4.5*1024*1024),['text','image','card_code','lang']),ip));
          if(action==='ask') { const i=object(await body(req),['question','lang'],['question']); return send(200,await askText({features,ai,cfg,key,question:i.question,lang:i.lang,ip})); }
        }
      }

      const match=url.pathname.match(/^\/api\/incidents\/([a-z0-9_.:-]+)\/(overview|evidence\/search|evidence\/related|evidence\/compare|observations|imports\/preview|imports\/([0-9a-f-]+)\/commit|reviews|sources|checks|tasks|tasks\/resolve|insight\/(?:heatmap|timeline|decay))$/);
      if(match) {
        const [,key,action,job]=match;
        if(req.method==='GET' && action==='overview') {
          for(const param of url.searchParams.keys()) if(param!=='as_of') fail('Unsupported query parameter.');
          return send(200,await workspace.overview(key,url.searchParams.get('as_of'),user));
        }
        if(req.method==='GET' && action==='evidence/search') {
          limit(req,'evidence-read',rate.read);
          return send(200,await workspace.evidenceSearch(key,{query:url.searchParams.get('q')??'',asOf:url.searchParams.get('as_of'),
            includeMeaning:url.searchParams.get('meaning')==='1'},user));
        }
        if(req.method==='GET' && action==='evidence/related') {
          limit(req,'evidence-read',rate.read);
          return send(200,await workspace.evidenceSearch(key,{similarTo:Number(url.searchParams.get('claim_id')),asOf:url.searchParams.get('as_of')},user));
        }
        if(req.method==='GET' && action==='evidence/compare') {
          limit(req,'evidence-read',rate.read);
          return send(200,await workspace.evidenceCompare(key,{left:Number(url.searchParams.get('left')),right:Number(url.searchParams.get('right')),asOf:url.searchParams.get('as_of')},user));
        }
        if(req.method==='GET' && action==='sources') return send(200,await workspace.sources(key,user));
        if(req.method==='GET' && action==='checks') return send(200,await workspace.checks(key,user));
        if(req.method==='GET' && action==='tasks') return send(200,await workspace.tasks(key,user));
        if(req.method==='POST' && action==='tasks/resolve') return send(201,await workspace.resolveTask(key,await body(req),user));
        if(req.method==='GET' && insight && action.startsWith('insight/')) {
          limit(req,'insight',rate.insight);
          const q=name=>url.searchParams.get(name)||undefined,kind=action.slice('insight/'.length),asOf=q('as_of');
          if(kind==='heatmap') return send(200,await insight.heatmap(key,{asOf,buckets:q('buckets')},user));
          if(kind==='timeline') return send(200,await insight.timeline(key,{asOf,entity_key:q('entity_key'),variable_key:q('variable_key'),scope_key:q('scope_key')},user));
          return send(200,await insight.decay(key,{asOf},user));
        }
        if(req.method==='POST' && action==='observations') return send(201,await workspace.submit(key,await body(req),user));
        if(req.method==='POST' && action==='imports/preview') return send(201,await workspace.preview(key,await body(req),user));
        if(req.method==='POST' && job) { object(await body(req),[]);return send(200,await workspace.commit(key,job,user)); }
        if(req.method==='POST' && action==='reviews') return send(201,await workspace.review(key,await body(req),user));
        fail('Method not allowed.',405);
      }
      const web=req.method==='GET'?await serveWeb(url.pathname):null;
      if(web) { res.writeHead(web.status,web.headers); return res.end(web.body); }
      fail('Not found.',404);
    } catch(error) {
      const clean=error instanceof HttpError?error:error?.name==='AiUnavailableError'?new HttpError(error.status,error.message):dbError(error);
      if(!(error instanceof HttpError) && error?.name!=='AiUnavailableError') console.error('Request failed:',error.code??error.name,errorLocation(error));   // where, never what: no request data in logs
      if(!res.headersSent) send(clean.status,{error:clean.message}); else res.end();
    }
  });
  server.requestTimeout=30000;server.headersTimeout=10000;
  if(features && ai && cfg && cfg.live.enabled) {
    live=createLiveBridge({features,ai,cfg,getOrigin:()=>baseOrigin,clientIp});
    server.on('upgrade',live.handle);
    server.on('close',()=>live.close());
  }
  server.on('listening',()=>{baseOrigin??=`http://127.0.0.1:${server.address().port}`;});
  return server;
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const cfg=loadConfig(),db=database(),port=cfg.port;
  const authMode=process.env.AUTH_MODE==='demo'?'demo':'keys';
  if(authMode==='demo') console.warn('AUTH_MODE=demo: anyone who can reach this server can act as an analyst or responder. Use it for local development and supervised demos only.');
  const accounts=JSON.parse(process.env.APP_ACCOUNTS??'[]');
  for(const a of accounts) {
    if(!['analyst','responder'].includes(a.role) || !Array.isArray(a.incidents) || !a.actor_key || typeof a.token!=='string' || a.token.length<24) throw new Error('Invalid APP_ACCOUNTS configuration.');
  }
  // Usage is logged by counts and model names only; prompts and answers are never stored.
  const onUsage=u=>db.transaction('public',c=>c.query(`INSERT INTO workspace.ai_usage(feature,provider,model,outcome,latency_ms,input_tokens,output_tokens)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[u.feature,u.provider,u.model,u.outcome,u.latency_ms,u.input_tokens,u.output_tokens])).catch(()=>{});
  const ai=createAi(cfg,{onUsage});
  const workspace=new Workspace(db,{dataDir:process.env.APP_DATA_DIR??'.data',defaultTimeZone:cfg.timeZone,ai});
  const features=new PublicFeatures({workspace,db,cfg,ai});
  const insight=new Insight({workspace,db,cfg});
  const server=createApp({workspace,features,insight,ai,cfg,accounts,origin:process.env.APP_ORIGIN||cfg.baseUrl||undefined,secureCookies:process.env.APP_SECURE_COOKIES==='true',trustProxy:cfg.trustProxy,authMode});
  const host=cfg.host;
  server.listen(port,host,()=>console.log(`FeelFree workspace: http://${host}:${port}  (AI: ${cfg.ai.provider}, voice: ${cfg.live.enabled?'on':'off'}, routes: ${cfg.routes.provider})`));
  const shutdown=()=>server.close(()=>db.close().then(()=>process.exit(0)));
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
}
