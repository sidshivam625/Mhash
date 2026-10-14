-- How wrong was the displayed picture? For one simulated run, ask the system what it would show for every tracked
-- categorical status once an hour, and compare with the hidden truth in sim.truth.
--   docker compose exec -T db psql -U ft_owner -d fftrust -X -v run=sim-wildfire-rich-s42 -f - < sim/picture_accuracy.sql
-- Columns: share of checks where the system had no accepted observation (honest "unknown"), showed a value that
-- was wrong, was right, and - the dangerous one - showed a WRONG value that looked recent (< 30 min old).
-- This measures the SIMULATOR's assumptions, not real-world accuracy.
WITH r AS (SELECT * FROM sim.runs WHERE run_key = :'run'),
cp AS (SELECT generate_series(r.timeline_start + interval '2 hours', r.timeline_end, interval '1 hour') AS t FROM r),
items AS (
  SELECT e.entity_key, m.variable_key
  FROM r JOIN analysis.coverage_inventories i ON i.incident_id = r.incident_id
  JOIN analysis.inventory_members m USING (inventory_id)
  JOIN core.entities e ON e.entity_id = m.entity_id
  JOIN ref.variables v ON v.variable_key = m.variable_key AND v.value_kind = 'categorical'),
shown AS (
  SELECT it.variable_key, lo.accepted_value_text AS shown, lo.observation_age,
         (SELECT tr.value_text FROM sim.truth tr, r WHERE tr.run_key = r.run_key AND tr.entity_key = it.entity_key
            AND tr.variable_key = it.variable_key AND tr.valid_from <= cp.t AND cp.t < tr.valid_to) AS truth
  FROM items it CROSS JOIN cp
  CROSS JOIN LATERAL analysis.latest_observation(it.entity_key, it.variable_key, 'synthetic_scenario', cp.t) lo)
SELECT variable_key,
       count(*) AS checks,
       round(100.0 * count(*) FILTER (WHERE shown IS NULL) / count(*), 1) AS pct_unknown,
       round(100.0 * count(*) FILTER (WHERE shown IS NOT NULL AND shown <> truth) / count(*), 1) AS pct_wrong,
       round(100.0 * count(*) FILTER (WHERE shown = truth) / count(*), 1) AS pct_right,
       round(100.0 * count(*) FILTER (WHERE shown <> truth AND observation_age < interval '30 minutes') / count(*), 1) AS pct_wrong_but_recent
FROM shown WHERE truth IS NOT NULL
GROUP BY variable_key ORDER BY variable_key;
