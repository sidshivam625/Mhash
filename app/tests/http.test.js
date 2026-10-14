import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server.js';

test('HTTP authenticates server-side sessions, denies cross-origin writes, and serves CSP-protected UI',async t=>{
  const token='test-access-key-at-least-24-characters';
  const workspace={bootstrap:async user=>({role:user?.role??'public'}),preview:async()=>{throw new Error('unexpected privileged call');}};
  const app=createApp({workspace,accounts:[{token,role:'responder',name:'Tester',incidents:['demo-flood-01'],actor_key:'workspace-responder'}]});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const base=`http://127.0.0.1:${app.address().port}`;
  const request=(url,body,headers={})=>fetch(base+url,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
  assert.deepEqual(await(await request('/api/bootstrap')).json(),{role:'public'});
  assert.equal((await request('/api/session',{token},{Origin:'https://untrusted.example'})).status,403);
  assert.equal((await request('/api/session',{token:'wrong'})).status,401);
  assert.equal((await request('/api/session',{token,role:'analyst'})).status,400);
  const login=await request('/api/session',{token});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie');assert.match(cookie,/HttpOnly; SameSite=Strict/);
  assert.deepEqual(await(await request('/api/bootstrap',undefined,{Cookie:cookie})).json(),{role:'responder'});
  const html=await request('/');assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/script-src 'self'/);
  assert.match(await html.text(),/Evidence explorer/);
  assert.equal((await request('/api/../../.env')).status,404);
  await request('/api/logout',{}, {Cookie:cookie});
  assert.deepEqual(await(await request('/api/bootstrap',undefined,{Cookie:cookie})).json(),{role:'public'});
});
