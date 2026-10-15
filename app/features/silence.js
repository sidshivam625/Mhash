// silenceCard: "No one has reported on Bridge Road since 06:40." Silence is information only if we can say WHY
// it is silent. A feed that has stopped is a different fact from a place nobody has written about, and neither
// is evidence that nothing changed. This module separates the two and never turns silence into "all clear".
import { fmtWhen, agoText } from './time.js';

const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function medianGapSeconds(timesDesc) {
  const ms = timesDesc.map(t => Date.parse(t)).filter(Number.isFinite).sort((a, b) => b - a);
  const gaps = [];
  for (let i = 0; i < ms.length - 1; i++) { const g = (ms[i] - ms[i + 1]) / 1000; if (g > 0) gaps.push(g); }
  return gaps.length >= 2 ? median(gaps) : null;
}

// What each item and each feed has actually done, as of the cutoff and from what was known by then.
export async function loadActivity(c, { incidentId, mode, cutoff }) {
  const base = `WITH k AS (
      SELECT e.entity_key, c.variable_key, c.scope_key, d.dataset_key, d.title AS source, d.expected_cadence_seconds,
             c.observed_end, coalesce(r.scenario_received_at, r.ingested_at) AS received_at
      FROM core.current_versions_known_at($1,$3) r
      JOIN core.record_incidents ri ON ri.record_id=r.record_id AND ri.incident_id=$2
      JOIN analysis.claims c ON c.record_id=r.record_id
      JOIN core.entities e ON e.entity_id=c.entity_id
      JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$2
      JOIN core.datasets d ON d.dataset_id=r.dataset_id
      JOIN analysis.claim_review_state_at($3) rs ON rs.claim_id=c.claim_id
      WHERE c.claim_kind='observation' AND c.observed_end IS NOT NULL AND c.observed_end<=$3 AND rs.review_state<>'rejected')`;
  const items = (await c.query(`${base}, ranked AS (
      SELECT *, row_number() OVER (PARTITION BY entity_key,variable_key,scope_key ORDER BY observed_end DESC) AS rn FROM k)
    SELECT entity_key, variable_key, scope_key,
           (array_agg(observed_end ORDER BY observed_end DESC) FILTER (WHERE rn<=12)) AS times,
           array_agg(DISTINCT dataset_key::text) AS datasets   -- cast: node-pg returns arrays of domain types as a raw string
    FROM ranked GROUP BY entity_key, variable_key, scope_key`, [mode, incidentId, cutoff])).rows;
  const feeds = (await c.query(`${base}, ranked AS (
      SELECT *, row_number() OVER (PARTITION BY dataset_key ORDER BY received_at DESC) AS rn FROM k)
    SELECT dataset_key, max(source) AS source, max(expected_cadence_seconds) AS cadence_seconds, count(*)::int AS reports,
           (array_agg(received_at ORDER BY received_at DESC) FILTER (WHERE rn<=12)) AS received
    FROM ranked GROUP BY dataset_key`, [mode, incidentId, cutoff])).rows;
  const health = (await c.query(`SELECT dataset_key, health FROM raw.source_health WHERE dataset_key = ANY($1::text[])`, [feeds.map(f => f.dataset_key)])).rows;
  return { items, feeds, health: new Map(health.map(h => [h.dataset_key, h.health])) };
}

function feedStatus(feed, health, { cutoffMs, factor, defaultSeconds }) {
  const last = feed.received?.length ? Date.parse(feed.received[0]) : null;
  const gap = medianGapSeconds(feed.received ?? []) ?? feed.cadence_seconds ?? null;
  const limit = Math.max(600, factor * (gap ?? defaultSeconds / factor)) * 1000;
  const failing = health === 'collector_failing';
  const quiet = last === null ? true : cutoffMs - last > limit;
  return { dataset_key: feed.dataset_key, source: feed.source, last_received_at: last === null ? null : new Date(last).toISOString(),
    status: failing ? 'failing' : quiet ? 'quiet' : 'active', usual_gap_seconds: gap, reports: feed.reports };
}

export function classifySilence({ items, activity, cutoffMs, tz, factor, defaultSeconds, limit, contributable = new Set() }) {
  const byItem = new Map(activity.items.map(a => [`${a.entity_key}|${a.variable_key}|${a.scope_key}`, a]));
  const feeds = activity.feeds.map(f => feedStatus(f, activity.health.get(f.dataset_key), { cutoffMs, factor, defaultSeconds }));
  const feedOf = new Map(feeds.map(f => [f.dataset_key, f]));
  const out = [];
  for (const item of items) {
    if (item.state === 'fresh') continue;
    const act = byItem.get(item.id);
    const key = `${item.entity_key}|${item.variable_key}`;
    const contribute = contributable.has(key) ? { entity_key: item.entity_key, variable_key: item.variable_key } : null;
    if (!act?.times?.length) {
      out.push({ id: item.id, entity_key: item.entity_key, name: item.name, variable_key: item.variable_key, variable_name: item.variable_name,
        cause: 'never_reported', last_report_at: null, silent_seconds: null, contribute,
        text: `${item.name}: no one has reported ${item.variable_name} for this incident. That is not the same as nothing happening.` });
      continue;
    }
    const lastMs = Date.parse(act.times[0]), silentSeconds = (cutoffMs - lastMs) / 1000;
    const gap = medianGapSeconds(act.times);
    const threshold = Math.max(item.limit_seconds ?? defaultSeconds, factor * (gap ?? 0));
    if (silentSeconds <= threshold) continue;
    const sources = act.datasets.map(d => feedOf.get(d)).filter(Boolean);
    const allDown = sources.length > 0 && sources.every(s => s.status !== 'active');
    const since = fmtWhen(lastMs, tz, cutoffMs);
    let cause, text;
    if (allDown) {
      cause = 'source_down';
      const names = sources.map(s => s.source).join(', ');
      const down = sources.some(s => s.status === 'failing') ? 'its collector is failing' : `it has reported nothing since ${fmtWhen(Date.parse(sources[0].last_received_at), tz, cutoffMs)}`;
      text = `${item.name}: no report since ${since} (${agoText(silentSeconds)} ago). The feed that normally covers it (${names}) has itself gone quiet: ${down}. The silence may be a feed problem rather than a quiet place.`;
    } else {
      cause = 'nothing_reported';
      text = `${item.name}: no one has reported ${item.variable_name} since ${since} (${agoText(silentSeconds)} ago). The sources that cover it are still reporting about other places, so nothing has been said about this one.`;
    }
    out.push({ id: item.id, entity_key: item.entity_key, name: item.name, variable_key: item.variable_key, variable_name: item.variable_name,
      cause, last_report_at: new Date(lastMs).toISOString(), silent_seconds: Math.round(silentSeconds), last_value: item.value, contribute, text });
  }
  out.sort((a, b) => (b.silent_seconds ?? Infinity) - (a.silent_seconds ?? Infinity));
  const counts = { source_down: 0, nothing_reported: 0, never_reported: 0 };
  for (const o of out) counts[o.cause]++;
  return { silent: out.slice(0, limit), counts, total: out.length, feeds };
}
