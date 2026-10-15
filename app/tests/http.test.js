import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { fakeGoogle, signInAs } from './fake-google.js';
import { parseUsers } from '../auth.js';

test('HTTP authenticates server-side sessions, denies cross-origin writes, and serves CSP-protected UI',async t=>{
  const workspace={bootstrap:async user=>({role:user?.role??'public'}),preview:async()=>{throw new Error('unexpected privileged call');}};
  const webRoot=await mkdtemp(path.join(tmpdir(),'ff-http-'));await writeFile(path.join(webRoot,'index.html'),'<!doctype html><title>SIGNAL app</title>');t.after(()=>rm(webRoot,{recursive:true,force:true}));
  const fake=fakeGoogle({users:parseUsers(JSON.stringify([{email:'tester@example.com',role:'responder',name:'Tester',incidents:['demo-flood-01']}]))});
  const app=createApp({workspace,webRoot,authMode:'google',google:fake.google});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const base=`http://127.0.0.1:${app.address().port}`;
  const request=(url,body,headers={})=>fetch(base+url,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
  assert.deepEqual(await(await request('/api/bootstrap')).json(),{role:'public',auth_mode:'google'});
  assert.equal((await request('/api/session',{role:'analyst'},{Origin:'https://untrusted.example'})).status,403);
  assert.equal((await request('/api/session',{role:'analyst'})).status,400);          // roles cannot be self-assigned
  const login=await signInAs(base,fake,{email:'tester@example.com',name:'Tester'});assert(login.cookie);
  const cookie=login.cookie;
  assert.deepEqual(await(await request('/api/bootstrap',undefined,{Cookie:cookie})).json(),{role:'responder',auth_mode:'google'});
  const html=await request('/');assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/script-src 'self'/);
  assert.match(await html.text(),/SIGNAL app/);
  const spa=await request('/c/FF-ABCD2345');assert.equal(spa.status,200);assert.match(await spa.text(),/SIGNAL app/);
  assert.equal((await request('/api/../../.env')).status,404);
  await request('/api/logout',{}, {Cookie:cookie});
  assert.deepEqual(await(await request('/api/bootstrap',undefined,{Cookie:cookie})).json(),{role:'public',auth_mode:'google'});
});
