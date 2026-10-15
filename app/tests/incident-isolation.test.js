import test from 'node:test';
import assert from 'node:assert/strict';
import { Workspace } from '../service.js';
import { loadActivity } from '../features/silence.js';
import { loadHeldTexts } from '../features/rumor.js';
import { loadInsightData } from '../features/insight.js';

test('evidence() enforces core.record_incidents join to isolate incidents sharing an entity', async () => {
  const executedQueries = [];
  const fakeDb = {
    transaction: async (kind, fn) => {
      const fakeClient = {
        query: async (sql, params) => {
          executedQueries.push({ sql, params });
          return { rows: [] };
        }
      };
      return fn(fakeClient);
    }
  };

  const ws = new Workspace(fakeDb);
  const incident = { incident_id: 42, incident_key: 'incident-alpha', data_mode: 'live' };
  const cutoff = '2026-10-14T08:00:00.000Z';

  await ws.db.transaction('read', async c => ws.evidence(c, incident, cutoff));

  assert.equal(executedQueries.length, 1);
  const sql = executedQueries[0].sql;
  assert.match(sql, /JOIN core\.record_incidents ri ON ri\.record_id=r\.record_id AND ri\.incident_id=\$2/);
  assert.equal(executedQueries[0].params[1], 42);
});

test('snapshot() replay_range scopes strictly by core.record_incidents', async () => {
  const executedQueries = [];
  const fakeDb = {
    transaction: async (kind, fn) => {
      const fakeClient = {
        query: async (sql, params) => {
          executedQueries.push({ sql, params });
          if (/SELECT \* FROM core\.incidents/.test(sql)) return { rows: [{ incident_id: 10, incident_key: 'demo-1', data_mode: 'live', visibility: 'public' }] };
          if (/ops\.server_now/.test(sql)) return { rows: [{ now: new Date('2026-10-14T08:00:00Z'), first_known_at: '2026-10-14T04:00:00Z', server_now: new Date('2026-10-14T08:00:00Z') }] };
          if (/analysis\.freshness_rules/.test(sql)) return { rows: [] };
          return { rows: [] };
        }
      };
      return fn(fakeClient);
    }
  };

  const ws = new Workspace(fakeDb);
  const user = { role: 'analyst', incidents: ['demo-1'], actor_key: 'analyst-1' };
  await ws.overview('demo-1', null, user);

  const replayQuery = executedQueries.find(q => /min\(k\.knowledge_at\)/.test(q.sql));
  assert.ok(replayQuery, 'replay_range query should have executed');
  assert.match(replayQuery.sql, /JOIN core\.record_incidents ri ON ri\.record_id=r\.record_id AND ri\.incident_id=\$2/);
  assert.doesNotMatch(replayQuery.sql, /WHERE EXISTS\(SELECT 1 FROM analysis\.claims cl JOIN core\.entity_incidents ei USING\(entity_id\)/);
  assert.equal(replayQuery.params[1], 10);
});

test('insert() writes core.record_incidents for both new records and duplicate retries', async () => {
  const insertedQueries = [];
  let existingRecord = null;

  const fakeClient = {
    query: async (sql, params) => {
      insertedQueries.push({ sql, params });
      if (/SELECT record_id,content_sha256 FROM core\.records/.test(sql)) {
        return { rows: existingRecord ? [existingRecord] : [] };
      }
      if (/INSERT INTO core\.records/.test(sql)) {
        return { rows: [{ record_id: '999', ingested_at: '2026-10-14T08:00:00Z' }] };
      }
      if (/INSERT INTO analysis\.claims/.test(sql)) {
        return { rows: [{ claim_id: '888' }] };
      }
      return { rows: [] };
    }
  };

  const ws = new Workspace({});
  const dataset = { dataset_id: 1, data_mode: 'live' };
  const item = { entity_id: 101, entity_key: 'road-r12', variable_key: 'accessibility', value_num: null, value_text: 'open', unit_key: '', observed_at: '2026-10-14T07:00:00Z', scope_key: '' };

  // 1. First insert (new record)
  const res1 = await ws.insert(fakeClient, dataset, item, 5, 'raw-1', 'client-001', 77);
  assert.equal(res1.duplicate, false);
  assert.equal(res1.record_id, '999');

  const recordIncidentInsert = insertedQueries.find(q => /INSERT INTO core\.record_incidents/.test(q.sql));
  assert.ok(recordIncidentInsert, 'core.record_incidents must be inserted');
  assert.deepEqual(recordIncidentInsert.params, ['999', 77]);

  // 2. Duplicate retry with same content
  insertedQueries.length = 0;
  const canonical = JSON.stringify({ entity_key: item.entity_key, variable_key: item.variable_key, value_num: item.value_num, value_text: item.value_text, unit_key: item.unit_key, observed_at: item.observed_at, scope_key: item.scope_key, note: '' });
  existingRecord = { record_id: '999', content_sha256: ws.insert ? (await import('../validation.js')).hash(canonical) : null };

  const res2 = await ws.insert(fakeClient, dataset, item, 5, 'raw-1', 'client-001', 77);
  assert.equal(res2.duplicate, true);
  const dupIncidentInsert = insertedQueries.find(q => /INSERT INTO core\.record_incidents/.test(q.sql));
  assert.ok(dupIncidentInsert, 'duplicate submissions must ensure core.record_incidents entry exists');
  assert.deepEqual(dupIncidentInsert.params, ['999', 77]);
});

test('review() enforces core.record_incidents and prevents cross-incident review or self-review', async () => {
  let queriedClaim = null;
  const executedQueries = [];
  const fakeDb = {
    transaction: async (kind, fn) => {
      const fakeClient = {
        query: async (sql, params) => {
          executedQueries.push({ sql, params });
          if (/SELECT \* FROM core\.incidents/.test(sql)) return { rows: [{ incident_id: 50, incident_key: 'incident-alpha', visibility: 'private' }] };
          if (/SELECT actor_id FROM ops\.actors/.test(sql)) return { rows: [{ actor_id: 100 }] };
          if (/SELECT c\.claim_id,r\.submitted_by/.test(sql)) return { rows: queriedClaim ? [queriedClaim] : [] };
          if (/INSERT INTO analysis\.review_events/.test(sql)) return { rows: [{ review_id: 1, created_at: '2026-10-14T08:00:00Z' }] };
          return { rows: [] };
        }
      };
      return fn(fakeClient);
    }
  };

  const ws = new Workspace(fakeDb);
  const analyst = { role: 'analyst', incidents: ['incident-alpha'], actor_key: 'analyst-1' };

  // 1. Query strictly checks core.record_incidents
  queriedClaim = { claim_id: 123, submitted_by: 999 }; // submitted by someone else
  const res = await ws.review('incident-alpha', { claim_id: 123, decision: 'accept', rationale: 'Verified' }, analyst);
  assert.equal(res.review_id, 1);

  const claimQuery = executedQueries.find(q => /SELECT c\.claim_id,r\.submitted_by/.test(q.sql));
  assert.ok(claimQuery);
  assert.match(claimQuery.sql, /JOIN core\.record_incidents ri ON ri\.record_id=r\.record_id AND ri\.incident_id=\$2/);
  assert.equal(claimQuery.params[0], 123);
  assert.equal(claimQuery.params[1], 50);

  // 2. Cross-incident claim not linked to this incident returns 404
  queriedClaim = null;
  await assert.rejects(
    () => ws.review('incident-alpha', { claim_id: 999, decision: 'accept', rationale: 'Cross-incident' }, analyst),
    err => err.status === 404 && /Claim not found/.test(err.message)
  );

  // 3. Self-review rejected (403)
  queriedClaim = { claim_id: 123, submitted_by: 100 }; // submitted by same actor
  await assert.rejects(
    () => ws.review('incident-alpha', { claim_id: 123, decision: 'accept', rationale: 'Self-review' }, analyst),
    err => err.status === 403 && /Ask another reviewer/.test(err.message)
  );
});

test('silence, rumor, and insight queries scope records through core.record_incidents', async () => {
  const executed = [];
  const fakeClient = {
    query: async (sql, params) => {
      executed.push({ sql, params });
      return { rows: [] };
    }
  };

  // 1. silence loadActivity
  await loadActivity(fakeClient, { incidentId: 21, mode: 'live', cutoff: '2026-10-14T08:00:00Z' });
  const silenceQuery = executed.find(q => /WITH k AS/.test(q.sql));
  assert.ok(silenceQuery, 'silence query executed');
  assert.match(silenceQuery.sql, /JOIN core\.record_incidents ri ON ri\.record_id=r\.record_id AND ri\.incident_id=\$2/);
  assert.equal(silenceQuery.params[1], 21);

  // 2. rumor loadHeldTexts
  executed.length = 0;
  await loadHeldTexts(fakeClient, { incidentId: 22, mode: 'live', cutoff: '2026-10-14T08:00:00Z' });
  const rumorQuery = executed[0];
  assert.ok(rumorQuery, 'rumor query executed');
  assert.match(rumorQuery.sql, /JOIN core\.record_incidents ri ON ri\.record_id=r\.record_id AND ri\.incident_id=\$2/);
  assert.equal(rumorQuery.params[1], 22);

  // 3. insight loadInsightData
  executed.length = 0;
  await loadInsightData(fakeClient, { incident: { incident_id: 23, data_mode: 'live' }, cutoff: '2026-10-14T08:00:00Z', maxRows: 100 });
  const insightQuery = executed.find(q => /core\.current_versions_known_at/.test(q.sql));
  assert.ok(insightQuery, 'insight query executed');
  assert.match(insightQuery.sql, /JOIN core\.record_incidents ri ON ri\.record_id = r\.record_id AND ri\.incident_id = \$2/);
  assert.equal(insightQuery.params[1], 23);
});
