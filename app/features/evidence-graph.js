// The evidence graph the assistant draws: which reports (articles, bulletins, field notes, readings) exist about which places,
// who sent them, how they relate to each other, and which places depend on or may affect each other. New arrivals are marked.
//
//   report ──ABOUT──► place        report ──FROM──► source          place ──MAY_AFFECT / DEPENDS_ON──► place (reviewed graph links)
//   report ──MATCHING_REPORTS / DISAGREES / POSSIBLE_CHANGE──► report
//   report ──SHARED_DECLARED_ORIGIN──► report   (a shared declaration is not independent confirmation)
//
// Pure: built from rows the caller already read (the incident snapshot's evidence and the place links), so it is testable.

const HOUR = 3600_000;
const valueOf = r => r.value_text ?? r.value_num ?? null;
const receivedOf = r => Date.parse(r.scenario_received_at ?? r.ingested_at ?? '') || null;

/**
 * @param {object} p
 * @param {object[]} p.evidence    snapshot evidence rows (newest observation first)
 * @param {object[]} p.links       place-to-place relations: { relation_type, from_key, to_key, quality_status, method }
 * @param {object[]} p.entities    { entity_key, name, entity_type }
 * @param {string}  [p.entityKey]  focus on one place (and the places linked to it)
 * @param {number}  [p.limit]      most reports to draw
 * @param {number[]} [p.priorityClaimIds] report pairs already flagged by the incident's comparison cards
 * @param {number[][]} [p.priorityPairs] flagged pairs to show together before filling with recent reports
 * @param {string}  p.cutoff       knowledge cutoff used to read the evidence
 * @param {number}  [p.newHours]   a report is "new" when it arrived within this many hours before the cutoff
 */
export function buildEvidenceGraph({ evidence, links, entities, cutoff, entityKey = '', limit = 60, newHours = 3, priorityClaimIds = [], priorityPairs = [] }) {
  const placeName = new Map(entities.map(e => [e.entity_key, e]));
  const linked = new Set(entityKey ? [entityKey, ...links.filter(l => l.from_key === entityKey || l.to_key === entityKey).flatMap(l => [l.from_key, l.to_key])] : []);
  const eligible = evidence.filter(r => !entityKey || linked.has(r.entity_key))
    .filter(r => r.review_state !== 'rejected')
    .sort((a, b) => (receivedOf(b) ?? 0) - (receivedOf(a) ?? 0));
  const eligibleIds = new Set(eligible.map(r => Number(r.claim_id)));
  const priority = new Set();
  for (const pair of priorityPairs) {
    if (priority.size + 2 > Math.floor(limit / 2)) break;
    if (pair.every(id => eligibleIds.has(Number(id)))) pair.forEach(id => priority.add(Number(id)));
  }
  for (const id of priorityClaimIds) if (priority.size < Math.floor(limit / 2) && eligibleIds.has(Number(id))) priority.add(Number(id));
  const selected = eligible.filter(r => priority.has(Number(r.claim_id)));
  const selectedIds = new Set(selected.map(r => r.claim_id));
  const pool = [...selected, ...eligible.filter(r => !selectedIds.has(r.claim_id)).slice(0, limit - selected.length)];
  const newest = Math.max(0, ...pool.map(receivedOf).filter(Boolean));
  const cutoffMs = Date.parse(cutoff);
  const nodes = new Map(), edges = [];
  const node = (id, n) => { if (!nodes.has(id)) nodes.set(id, { id, ...n }); return id; };

  for (const r of pool) {
    const place = node(`place:${r.entity_key}`, { kind: 'place', label: r.name ?? placeName.get(r.entity_key)?.name ?? r.entity_key, entity_key: r.entity_key,
      entity_type: r.entity_type ?? placeName.get(r.entity_key)?.entity_type ?? null, focus: r.entity_key === entityKey });
    const source = node(`source:${r.source}`, { kind: 'source', label: r.source, publisher: r.publisher ?? null });
    const received = receivedOf(r);
    const report = node(`claim:${r.claim_id}`, { kind: 'report', label: `${String(r.variable_key).replaceAll('_', ' ')}: ${valueOf(r) ?? '?'}${r.unit_key && r.value_num != null ? ` ${r.unit_key}` : ''}`,
      claim_id: Number(r.claim_id), entity_key: r.entity_key, variable_key: r.variable_key, value: valueOf(r), observed_start: r.observed_start ?? null, observed_end: r.observed_end ?? null,
      received_at: received ? new Date(received).toISOString() : null, review_state: r.review_state, source: r.source, note: r.note ?? null,
      is_new: !!received && Number.isFinite(cutoffMs) && received <= cutoffMs && cutoffMs - received <= newHours * HOUR });
    edges.push({ from: report, to: place, type: 'ABOUT' }, { from: report, to: source, type: 'FROM' });
  }
  for (const e of entities) if (entityKey && linked.has(e.entity_key)) node(`place:${e.entity_key}`, { kind: 'place', label: e.name, entity_key: e.entity_key, entity_type: e.entity_type, focus: e.entity_key === entityKey });

  // Reports about the same place and property, compared pairwise (newest few only, so the picture stays readable).
  const groups = new Map();
  for (const r of pool) {
    const k = `${r.entity_key}|${r.variable_key}|${r.scope_key ?? ''}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const byClaim = new Map(pool.map(r => [Number(r.claim_id), r]));
  const compared = new Set();
  let comparisonCount = 0;
  const compare = (a, b) => {
      if (!a || !b || a.entity_key !== b.entity_key || a.variable_key !== b.variable_key || a.scope_key !== b.scope_key) return;
      const pairKey = [a.claim_id, b.claim_id].sort((x, y) => x - y).join(':');
      if (compared.has(pairKey) || comparisonCount >= 40) return;
      compared.add(pairKey);
      if (a.declared_origin_key && a.declared_origin_key === b.declared_origin_key) {
        edges.push({ from: `claim:${a.claim_id}`, to: `claim:${b.claim_id}`, type: 'SHARED_DECLARED_ORIGIN' });
        comparisonCount++;
        return;
      }
      if (a.value_num != null || b.value_num != null || a.unit_key !== b.unit_key) return;
      const same = String(valueOf(a)) === String(valueOf(b));
      const overlap = a.observed_start && b.observed_start && a.observed_end && b.observed_end
        && Date.parse(a.observed_start) <= Date.parse(b.observed_end) && Date.parse(b.observed_start) <= Date.parse(a.observed_end);
      let type = null;
      if (overlap && same && a.source !== b.source) type = 'MATCHING_REPORTS';
      else if (overlap && !same) type = 'DISAGREES';
      else if (!same && a.observed_end && b.observed_end) type = 'POSSIBLE_CHANGE';
      if (type) { edges.push({ from: `claim:${a.claim_id}`, to: `claim:${b.claim_id}`, type }); comparisonCount++; }
  };
  for (const [left, right] of priorityPairs) compare(byClaim.get(Number(left)), byClaim.get(Number(right)));
  for (const rows of groups.values()) {
    const few = [...rows.filter(r => priority.has(Number(r.claim_id))), ...rows.filter(r => !priority.has(Number(r.claim_id))).slice(0, 8)];
    for (let i = 0; i < few.length; i++) for (let j = i + 1; j < few.length; j++) compare(few[i], few[j]);
  }
  for (const l of links) {
    if (entityKey && !(linked.has(l.from_key) && linked.has(l.to_key))) continue;
    const from = node(`place:${l.from_key}`, { kind: 'place', label: l.from_name ?? placeName.get(l.from_key)?.name ?? l.from_key, entity_key: l.from_key, focus: l.from_key === entityKey });
    const to = node(`place:${l.to_key}`, { kind: 'place', label: l.to_name ?? placeName.get(l.to_key)?.name ?? l.to_key, entity_key: l.to_key, focus: l.to_key === entityKey });
    edges.push({ from, to, type: l.relation_type, quality_status: l.quality_status, method: l.method });
  }
  const list = [...nodes.values()];
  const reports = list.filter(n => n.kind === 'report');
  const count = t => edges.filter(e => e.type === t).length;
  return {
    entity_key: entityKey || null, nodes: list, edges, truncated: eligible.length > limit,
    summary: { reports: reports.length, new_reports: reports.filter(n => n.is_new).length, places: list.filter(n => n.kind === 'place').length,
      sources: list.filter(n => n.kind === 'source').length, matching_reports: count('MATCHING_REPORTS'), disagrees: count('DISAGREES'), possible_changes: count('POSSIBLE_CHANGE'),
      shared_declared_origin: count('SHARED_DECLARED_ORIGIN'), place_links: edges.filter(e => !['ABOUT', 'FROM', 'MATCHING_REPORTS', 'DISAGREES', 'POSSIBLE_CHANGE', 'SHARED_DECLARED_ORIGIN'].includes(e.type)).length,
      newest_received: newest ? new Date(newest).toISOString() : null, new_window_hours: newHours }
  };
}
