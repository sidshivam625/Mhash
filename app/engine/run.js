// The engine's task step. It reads the evidence picture exactly as the screens do (same snapshot, same verdicts), decides
// what needs a field check (see tasks.js), and records that in the existing task tables.
//
// No schema is created or changed. Reads run as ft_analyst, writes as ft_engine, so the database itself refuses anything
// the engine role is not meant to do. A task is closed only the way the schema requires: a person reviews the evidence and
// records a 'resolve' decision; this step then writes the resolution and moves the task on.
import { Workspace, modeOf } from '../service.js';
import { planTasks, POLICY } from './tasks.js';

const ORDER = ['proposed', 'assigned', 'in_progress', 'submitted', 'reviewed', 'resolved'];
const OPEN = ['proposed', 'assigned', 'in_progress', 'submitted', 'reviewed'];
const CANCELLABLE = ['proposed', 'assigned'];
const one = async (client, sql, params = []) => (await client.query(sql, params)).rows[0];

/** Move a task forward one legal step at a time (the database refuses any other path). */
async function advance(client, task, to) {
  let at = ORDER.indexOf(task.status);
  const target = ORDER.indexOf(to);
  while (at < target) {
    at++;
    await client.query('UPDATE analysis.verification_tasks SET status = $2 WHERE task_id = $1', [task.task_id, ORDER[at]]);
  }
  return ORDER[Math.max(at, 0)];
}

/**
 * @returns {{created:number, refreshed:number, cancelled:number, advanced:number, resolved:number, open:number, skipped:string[]}}
 */
export async function runTasks(client, incidentKey) {
  const workspace = new Workspace(null);
  const summary = { created: 0, refreshed: 0, cancelled: 0, advanced: 0, resolved: 0, open: 0, skipped: [] };
  await client.query('BEGIN');
  try {
    // ---- read, as the analyst role ----
    await client.query('SET LOCAL ROLE ft_analyst');
    const incident = await one(client, 'SELECT * FROM core.incidents WHERE incident_key = $1', [incidentKey]);
    if (!incident) throw new Error(`No incident "${incidentKey}".`);
    if (incident.data_mode === 'archive') { await client.query('ROLLBACK'); summary.skipped.push('archived incidents are read-only'); return summary; }
    const cutoff = await workspace.cutoff(client);
    const snapshot = await workspace.snapshot(client, incident, cutoff, null);
    const labels = new Map((await client.query('SELECT variable_key, display_name FROM ref.variables')).rows.map(r => [r.variable_key, r.display_name]));
    await client.query('RESET ROLE');

    // ---- write, as the engine role ----
    await client.query('SET LOCAL ROLE ft_engine');
    const mode = modeOf(incident);
    const entities = new Map((await client.query(
      'SELECT e.entity_key, e.entity_id FROM core.entities e JOIN core.entity_incidents ei USING (entity_id) WHERE ei.incident_id = $1', [incident.incident_id])).rows
      .map(r => [r.entity_key, r.entity_id]));
    const prefix = `${incidentKey}|`;
    const openTasks = async () => (await client.query(
      `SELECT task_id, status, entity_id, variable_key, desired_observation_after, dedupe_key FROM analysis.verification_tasks
       WHERE run_mode = $1 AND status = ANY($2) AND left(dedupe_key, $3) = $4 ORDER BY task_id`, [mode, OPEN, prefix.length, prefix])).rows;

    // 1. Reconcile: tasks that evidence has since answered move forward.
    for (const task of await openTasks()) {
      const claims = (await client.query(
        `SELECT c.claim_id, s.review_state FROM analysis.claims c JOIN analysis.claim_review_state s USING (claim_id)
         WHERE c.entity_id = $1 AND c.variable_key = $2 AND c.observed_end IS NOT NULL
           AND ($3::timestamptz IS NULL OR c.observed_end >= $3)`, [task.entity_id, task.variable_key, task.desired_observation_after])).rows;
      const accepted = claims.some(c => ['accepted', 'not_required'].includes(c.review_state));
      const target = accepted ? 'reviewed' : claims.length ? 'submitted' : null;
      if (!target) continue;
      const decision = accepted && await one(client, `SELECT review_id FROM analysis.review_events WHERE task_id = $1 AND decision = 'resolve' ORDER BY review_id DESC LIMIT 1`, [task.task_id]);
      await client.query('SAVEPOINT reconcile');
      try {
        let status = await advance(client, task, target);
        if (decision) {
          await client.query(`INSERT INTO analysis.task_resolutions (task_id, review_id, resolution_kind) VALUES ($1, $2, 'evidence') ON CONFLICT DO NOTHING`, [task.task_id, decision.review_id]);
          status = await advance(client, { ...task, status }, 'resolved');
          summary.resolved++;
        }
        if (status !== task.status) summary.advanced++;
        await client.query('RELEASE SAVEPOINT reconcile');
      } catch (error) {
        // e.g. the reviewer's evidence does not address this task's property or time: leave the task where it is.
        await client.query('ROLLBACK TO SAVEPOINT reconcile');
        summary.skipped.push(`task ${task.task_id}: ${error.message}`);
      }
    }

    // 2. Plan: what needs a check now.
    const plan = planTasks({ cards: snapshot.cards, incidentKey, labelOf: key => labels.get(key) ?? key });
    for (const need of plan) {
      const entity_id = entities.get(need.entity_key);
      if (!entity_id) continue;
      const created = await one(client,
        `INSERT INTO analysis.verification_tasks (task_key, dedupe_key, entity_id, variable_key, run_mode, required_observation, reason_codes,
           priority_policy, priority_rank, priority_factors, assigned_role, desired_observation_after)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'responder', $11)
         ON CONFLICT (dedupe_key) DO NOTHING RETURNING task_id, status`,
        [need.task_key, need.dedupe_key, entity_id, need.variable_key, mode, need.required_observation, need.reason_codes, POLICY, need.priority_rank, need.priority_factors, cutoff]);
      if (created) {
        await advance(client, created, 'assigned');
        summary.created++;
      } else {
        const refreshed = await client.query(
          `UPDATE analysis.verification_tasks SET priority_rank = $2, priority_factors = $3 WHERE dedupe_key = $1 AND status = ANY($4)
             AND (priority_rank IS DISTINCT FROM $2 OR priority_factors IS DISTINCT FROM $3::jsonb)`, [need.dedupe_key, need.priority_rank, need.priority_factors, OPEN]);
        summary.refreshed += refreshed.rowCount;
      }
    }

    // 3. Retire: a task nobody has started whose need has gone is cancelled, never deleted.
    const wanted = new Set(plan.map(n => n.dedupe_key));
    for (const task of await openTasks()) {
      if (CANCELLABLE.includes(task.status) && !wanted.has(task.dedupe_key)) {
        await client.query(`UPDATE analysis.verification_tasks SET status = 'cancelled' WHERE task_id = $1`, [task.task_id]);
        summary.cancelled++;
      }
    }
    summary.open = (await openTasks()).length;

    const actor = await one(client, `SELECT actor_id FROM ops.actors WHERE actor_key = 'fixture-engine'`);
    if (actor) await client.query(`INSERT INTO ops.audit_events (actor_id, action, object_ref, outcome, detail) VALUES ($1, 'engine.tasks', $2, 'allowed', $3)`,
      [actor.actor_id, `incident:${incidentKey}`, JSON.stringify({ policy: POLICY, ...summary, skipped: summary.skipped.length })]);
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}
