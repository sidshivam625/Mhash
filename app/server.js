import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { database, dbError } from './db.js';
import { Workspace } from './service.js';
import { HttpError, fail, object, str } from './validation.js';
import { loadConfig } from './config.js';
import { createAi } from './ai/index.js';
import { PublicFeatures } from './features/public.js';
import { Insight } from './features/insight.js';
import { createLiveBridge } from './features/live.js';
import { askText } from './features/ask.js';
import { createStaffAssistant } from './features/staff-assistant.js';
import { normalizeCode } from './features/cards.js';
import { createStaticHandler } from './static.js';
import { createPipelineProxy } from './features/pipeline-proxy.js';
import { contentSecurityPolicy } from './csp.js';
import { SignInError, authFromEnv } from './auth.js';

const WEB_ROOT=new URL('../frontend/dist/',import.meta.url);
const PUBLIC_GET=/^\/api\/incidents\/([a-z0-9_.:-]+)\/(public|changes|silence|routes)$/;
const PUBLIC_POST=/^\/api\/incidents\/([a-z0-9_.:-]+)\/(cards|explain|brief|rumor-check|ask)$/;

// First stack frame of an unexpected error, so a 503 in the logs points at a line of code.
const errorLocation=error=>error?.stack?.split('\n')[1]?.trim()??'';

export function createApp({workspace,features=null,insight=null,ai=null,cfg=null,origin,secureCookies=false,trustProxy=false,authMode='none',google=null,rates={},webRoot=fileURLToPath(WEB_ROOT),pipelineUrl=''}) {
  // Requests per client per minute. Overridable so tests, which make many requests from one address, are not throttled.
  const rate={write:40,login:10,read:120,ai:20,insight:30,...rates};
  const sessions=new Map(),limits=new Map(),serveWeb=createStaticHandler(webRoot),pipeline=createPipelineProxy(pipelineUrl);
  const staffAssistant=createStaffAssistant({workspace,ai});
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
  const cookieOf=(req,name)=>(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith(`${name}=`))?.slice(name.length+1);
  const cookie=(name,value,{maxAge,sameSite='Strict',path='/'})=>`${name}=${value}; HttpOnly; SameSite=${sameSite}; Path=${path}; Max-Age=${maxAge}${secureCookies?'; Secure':''}`;
  // Sessions live in memory (one Cloud Run instance, see docs/deploy.md): a restart signs people out, which is the safe direction.
  function startSession(account) {
    for(const [k,s] of sessions) if(s.expires<Date.now()) sessions.delete(k);
    if(sessions.size>=1000) fail('Too many active sessions.',503);
    const session=randomBytes(32).toString('hex'); sessions.set(session,{account,expires:Date.now()+8*3600000});
    return cookie('ff_session',session,{maxAge:28800});
  }
  function userOf(req) {
    const token=cookieOf(req,'ff_session');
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
      // ---- the live pipeline (Python, see features/pipeline-proxy.js): streamed through, not parsed here ----
      if(url.pathname.startsWith('/api/pipeline/')) {
        if(!pipeline) return send(503,{error:'The live pipeline is not connected on this site. The recorded runs are shown instead.',offline:true});
        limit(req,'pipeline',rate.read);
        return await pipeline(req,res,url,user);
      }
      if(url.pathname==='/api/session' && req.method==='GET') return send(200,{auth_mode:authMode,user:user?{role:user.role,name:user.name,incidents:user.incidents}:null});
      if(url.pathname==='/api/session' && req.method==='POST') {
        limit(req,'login',rate.login);
        if(authMode!=='demo') fail(authMode==='google'?'Sign in with Google.':'Staff sign-in is not set up on this site.',400);
        // Demo roles: no key. Anyone who can reach the server can act as an analyst or responder, so this mode is for
        // local development and supervised demos only. Google sign-in is the real thing.
        const input=object(await body(req),['role'],['role']);
        if(!['analyst','responder'].includes(input.role)) fail('Choose analyst or responder.');
        const account={role:input.role,name:input.role==='analyst'?'Demo analyst':'Demo responder',actor_key:`workspace-${input.role}`,incidents:['*']};
        res.setHeader('Set-Cookie',startSession(account));
        return send(200,{user:{role:account.role,name:account.name,incidents:account.incidents}});
      }
      // ---- Google sign-in (see auth.js). Both steps are plain navigations, so they answer with redirects, never JSON. ----
      if(url.pathname==='/api/auth/google/start' && req.method==='GET') {
        limit(req,'login',rate.login);
        if(authMode!=='google') { res.writeHead(302,{Location:'/?sign_in=off'}); return res.end(); }
        const attempt=google.begin(`${baseOrigin}/api/auth/google/callback`);
        // Lax, not Strict: Google sends the browser back with a cross-site navigation, and the cookie has to come along.
        res.writeHead(302,{Location:attempt.url,'Set-Cookie':cookie('ff_oauth',attempt.state,{maxAge:attempt.maxAge,sameSite:'Lax',path:'/api/auth/google'})});
        return res.end();
      }
      if(url.pathname==='/api/auth/google/callback' && req.method==='GET') {
        limit(req,'login',rate.login);
        const done=(reason,extra={})=>{res.writeHead(302,{Location:reason?`/?sign_in=${reason}`:'/','Set-Cookie':[cookie('ff_oauth','',{maxAge:0,sameSite:'Lax',path:'/api/auth/google'}),...(extra.session?[extra.session]:[])]});return res.end();};
        if(authMode!=='google') return done('off');
        if(url.searchParams.get('error')) return done('cancelled');
        try {
          const account=await google.finish({code:url.searchParams.get('code'),state:url.searchParams.get('state')??'',cookieState:cookieOf(req,'ff_oauth'),redirectUri:`${baseOrigin}/api/auth/google/callback`});
          return done(null,{session:startSession(account)});
        } catch(error) {
          if(error instanceof SignInError) return done(error.code);
          throw error;
        }
      }
      if(url.pathname==='/api/logout' && req.method==='POST') {
        const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('ff_session='))?.slice(11);
        sessions.delete(token);res.setHeader('Set-Cookie',cookie('ff_session','',{maxAge:0}));return send(200,{ok:true});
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

      const match=url.pathname.match(/^\/api\/incidents\/([a-z0-9_.:-]+)\/(overview|assistant|graph|evidence\/search|evidence\/related|evidence\/compare|observations|imports\/preview|imports\/([0-9a-f-]+)\/commit|reviews|sources|checks|tasks|tasks\/resolve|insight\/(?:heatmap|timeline|decay))$/);
      if(match) {
        const [,key,action,job]=match;
        if(req.method==='POST' && action==='assistant') {
          limit(req,'ai',rate.ai);
          const input=object(await body(req),['question','context','as_of'],['question']);
          return send(200,await staffAssistant.ask({key,user,question:input.question,context:input.context??{},asOf:input.as_of??null,ip:clientIp(req)}));
        }
        if(req.method==='GET' && action==='graph') {
          limit(req,'evidence-read',rate.read);
          for(const param of url.searchParams.keys()) if(!['entity','as_of'].includes(param)) fail('Unsupported query parameter.');
          return send(200,await staffAssistant.evidenceGraph(key,String(url.searchParams.get('entity')??'').slice(0,127),user,url.searchParams.get('as_of')));
        }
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
    live=createLiveBridge({features,staffAssistant,userOf,ai,cfg,getOrigin:()=>baseOrigin,clientIp});
    server.on('upgrade',live.handle);
    server.on('close',()=>live.close());
  }
  server.on('listening',()=>{baseOrigin??=`http://127.0.0.1:${server.address().port}`;});
  return server;
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const cfg=loadConfig(),db=database(),port=cfg.port;
  const auth=authFromEnv(process.env);
  for(const note of auth.notes) console.warn(note);
  // Usage is logged by counts and model names only; prompts and answers are never stored.
  const onUsage=u=>db.transaction('public',c=>c.query(`INSERT INTO workspace.ai_usage(feature,provider,model,outcome,latency_ms,input_tokens,output_tokens)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[u.feature,u.provider,u.model,u.outcome,u.latency_ms,u.input_tokens,u.output_tokens])).catch(()=>{});
  const ai=createAi(cfg,{onUsage});
  const workspace=new Workspace(db,{dataDir:process.env.APP_DATA_DIR??'.data',defaultTimeZone:cfg.timeZone,ai});
  const features=new PublicFeatures({workspace,db,cfg,ai});
  const insight=new Insight({workspace,db,cfg});
  const server=createApp({workspace,features,insight,ai,cfg,origin:process.env.APP_ORIGIN||cfg.baseUrl||undefined,secureCookies:process.env.APP_SECURE_COOKIES==='true',trustProxy:cfg.trustProxy,authMode:auth.mode,google:auth.google,pipelineUrl:process.env.PIPELINE_URL||''});
  const host=cfg.host;
  server.listen(port,host,()=>console.log(`FeelFree workspace: http://${host}:${port}  (AI: ${cfg.ai.provider}, voice: ${cfg.live.enabled?'on':'off'}, routes: ${cfg.routes.provider})`));
  const shutdown=()=>server.close(()=>db.close().then(()=>process.exit(0)));
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
}
