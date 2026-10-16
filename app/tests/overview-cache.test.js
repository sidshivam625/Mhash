import test from 'node:test';
import assert from 'node:assert/strict';
import { Workspace } from '../service.js';

test('current overview reuses one snapshot per knowledge window and separates roles', async () => {
  let cutoff='2026-10-16T08:00:01Z', builds=0, accessChecks=0;
  const workspace=new Workspace({transaction: async (_mode, run) => run({})});
  workspace.incident=async (_c,key,user) => { accessChecks++; if(key!=='incident' || !user) throw new Error('denied'); return {incident_key:key}; };
  workspace.cutoff=async () => cutoff;
  workspace.snapshot=async (_c,_incident,asOf,user) => { builds++; return {cutoff:asOf,role:user.role}; };
  const analyst={role:'analyst',incidents:['incident']}, responder={role:'responder',incidents:['incident']};
  const first=await workspace.overview('incident',null,analyst);
  assert.equal((await workspace.overview('incident',null,analyst)),first);
  assert.equal(builds,1);
  assert.equal(accessChecks,2);
  await workspace.overview('incident',null,responder);
  assert.equal(builds,2);
  cutoff='2026-10-16T08:00:06Z';
  await workspace.overview('incident',null,analyst);
  assert.equal(builds,3);
  workspace.invalidateOverview('incident');
  await workspace.overview('incident',null,analyst);
  assert.equal(builds,4);
});

test('replay bypasses the current cache and failed work is retried', async () => {
  let builds=0;
  const workspace=new Workspace({transaction: async (_mode, run) => run({})});
  workspace.incident=async () => ({incident_key:'incident'});
  workspace.cutoff=async (_c,asOf) => asOf??'2026-10-16T08:00:01Z';
  workspace.snapshot=async () => { builds++; if(builds===1) throw new Error('temporary'); return {builds}; };
  const analyst={role:'analyst',incidents:['incident']};
  await assert.rejects(workspace.overview('incident',null,analyst),/temporary/);
  assert.deepEqual(await workspace.overview('incident',null,analyst),{builds:2});
  await workspace.overview('incident','2026-10-16T07:00:00Z',analyst);
  await workspace.overview('incident','2026-10-16T07:00:00Z',analyst);
  assert.equal(builds,4);
});
