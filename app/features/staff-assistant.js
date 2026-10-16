// Staff assistant tools return evidence-backed text and fixed widget payloads.
// Text and live voice call this same catalog, while the browser owns rendering.
import { fail } from '../validation.js';
import { modeOf } from '../service.js';
import { validateGrounded } from '../ai/guard.js';
import { buildEvidenceGraph } from './evidence-graph.js';

const string = description => ({ type: 'string', description });
const number = description => ({ type: 'number', description });
export const STAFF_TOOLS = [
  { name: 'get_picture', description: 'What is reported about a tracked place, how old it is, and what differs.', parameters: { type: 'object', properties: { entity_key: string('Exact tracked place key') }, required: ['entity_key'] } },
  { name: 'find_evidence', description: 'Find cited reports using words and similar meaning.', parameters: { type: 'object', properties: { query: string('Evidence to find') }, required: ['query'] } },
  { name: 'compare_reports', description: 'Compare two claims for conflict, change over time, scope and provenance.', parameters: { type: 'object', properties: { left: number('First claim ID'), right: number('Second claim ID') }, required: ['left', 'right'] } },
  { name: 'get_disagreements', description: 'Show places with conflicting reports or a possible state change, with report IDs.', parameters: { type: 'object', properties: {} } },
  { name: 'trace_connections', description: 'Show a focused evidence and dependency graph around a place.', parameters: { type: 'object', properties: { entity_key: string('Exact tracked place key') }, required: ['entity_key'] } },
  { name: 'evidence_graph', description: 'Draw the incident evidence network: reports, sources, places, provenance, disagreements and place relationships.', parameters: { type: 'object', properties: { entity_key: string('Optional tracked place key; omit for the whole incident') } } },
  { name: 'get_field_checks', description: 'Show open verification checks, reasons, and the observation each needs.', parameters: { type: 'object', properties: { entity_key: string('Optional tracked place key') } } },
  { name: 'get_model_context', description: 'Show the stored Chronos and freshness-model candidate for a place and property.', parameters: { type: 'object', properties: { entity_key: string('Exact tracked place key'), variable_key: string('Exact property key') }, required: ['entity_key', 'variable_key'] } },
  { name: 'get_source_gaps', description: 'Show reporting feeds that are quiet or failing.', parameters: { type: 'object', properties: {} } }
];

const analystOnly = new Set(['get_model_context', 'get_source_gaps']);
export const toolsForRole = role => STAFF_TOOLS.filter(tool => role === 'analyst' || !analystOnly.has(tool.name));
const widget = (type, data, ids = []) => ({ type, data, evidence_ids: ids });
const val = row => row?.value_text ?? row?.value_num ?? 'unknown';
const when = row => row?.observed_end ? new Date(row.observed_end).toISOString() : 'time unknown';

export function createStaffAssistant({ workspace, ai = null }) {
  async function evidenceGraph(key, entityKey, user, asOf = null) {
    workspace.permitted(user, key, ['analyst', 'responder']);
    const data = await workspace.overview(key, asOf, user);
    if (entityKey && !data.entities.some(entity => entity.entity_key === entityKey)) fail('Choose a place in this incident.');
    const links = await workspace.db.transaction('read', async c => {
      const incident = await workspace.incident(c, key, user);
      return (await c.query(`SELECT r.relation_id,r.relation_type,r.method,r.quality_status,
          fe.entity_key AS from_key,fe.name AS from_name,te.entity_key AS to_key,te.name AS to_name
        FROM analysis.relations r
        JOIN analysis.nodes fn ON fn.node_id=r.from_node_id JOIN core.entities fe ON fe.entity_id=fn.entity_id
        JOIN analysis.nodes tn ON tn.node_id=r.to_node_id JOIN core.entities te ON te.entity_id=tn.entity_id
        JOIN core.entity_incidents fi ON fi.entity_id=fe.entity_id AND fi.incident_id=$1
        JOIN core.entity_incidents ti ON ti.entity_id=te.entity_id AND ti.incident_id=$1
        WHERE ($2='' OR fe.entity_key=$2 OR te.entity_key=$2) AND r.relation_type<>'ABOUT'
          AND r.quality_status<>'rejected' AND r.known_from<=$3 AND (r.known_to IS NULL OR r.known_to>$3)
        ORDER BY r.relation_type,r.relation_id LIMIT 40`, [incident.incident_id, entityKey, data.cutoff])).rows;
    });
    const priorityClaimIds = data.cards.flatMap(card => card.comparison?.claim_ids ?? []);
    const priorityPairs = data.cards.filter(card => card.comparison).map(card => card.comparison.claim_ids);
    const graphData = buildEvidenceGraph({ evidence: data.evidence, links, entities: data.entities, cutoff: data.cutoff, entityKey, priorityClaimIds, priorityPairs });
    return { ...graphData, cutoff: data.cutoff, time_zone: data.time_zone, truncated: data.truncated || graphData.truncated };
  }

  async function graph(key, entityKey, user, asOf = null) {
    return workspace.db.transaction('read', async c => {
      const incident = await workspace.incident(c, key, user), cutoff = await workspace.cutoff(c, asOf);
      const root = (await c.query(`SELECT n.node_id FROM analysis.nodes n JOIN core.entities e USING(entity_id)
        JOIN core.entity_incidents ei USING(entity_id) WHERE ei.incident_id=$2 AND e.entity_key=$1`,
      [entityKey, incident.incident_id])).rows[0];
      if (!root) return { entity_key: entityKey, cutoff, nodes: [], edges: [], truncated: false };
      const rows = (await c.query(`SELECT walk.*,n.node_kind,e.entity_key,e.name,c.claim_id,c.variable_key,c.value_text,c.value_num,c.observed_end,
          r.relation_type,r.method,r.quality_status,r.from_node_id AS source_node_id,r.to_node_id AS target_node_id
        FROM analysis.neighborhood($1,3,80,25,$2,ARRAY['ABOUT','DERIVED_FROM','SUPERSEDES','SUPPORTS','CONTRADICTS','MAY_AFFECT','DEPENDS_ON','VERIFIES','ASSOCIATED_WITH'],'both') walk
        LEFT JOIN analysis.nodes n ON n.node_id=walk.node_id
        LEFT JOIN core.entities e ON e.entity_id=n.entity_id
        LEFT JOIN analysis.claims c ON c.claim_id=n.claim_id
        LEFT JOIN analysis.relations r ON r.relation_id=walk.via_relation_id
        WHERE walk.truncated OR (n.node_kind='entity' AND EXISTS
          (SELECT 1 FROM core.entity_incidents ei WHERE ei.entity_id=n.entity_id AND ei.incident_id=$3))
          OR (n.node_kind='claim' AND EXISTS (SELECT 1 FROM analysis.claims visible
            JOIN core.records_known_at($4,$2) known ON known.record_id=visible.record_id
            JOIN core.entity_incidents ei ON ei.entity_id=visible.entity_id AND ei.incident_id=$3
            WHERE visible.claim_id=n.claim_id AND (visible.observed_end IS NULL OR visible.observed_end<=$2)))
        ORDER BY walk.depth,walk.node_id`, [root.node_id, cutoff, incident.incident_id, modeOf(incident)])).rows;
      const nodes = rows.filter(row => row.node_id !== null).map(row => ({ id: Number(row.node_id), kind: row.node_kind,
        label: row.name ?? `Report ${row.claim_id}`, entity_key: row.entity_key, claim_id: row.claim_id ? Number(row.claim_id) : null,
        variable_key: row.variable_key, value: row.claim_id ? val(row) : null, observed_end: row.observed_end }));
      const visible = new Set(nodes.map(node => node.id));
      const edges = rows.filter(row => row.via_relation_id && visible.has(Number(row.source_node_id)) && visible.has(Number(row.target_node_id)))
        .map(row => ({ id: Number(row.via_relation_id), from: Number(row.source_node_id), to: Number(row.target_node_id),
          type: row.relation_type, method: row.method, quality_status: row.quality_status }));
      return { entity_key: entityKey, cutoff, nodes, edges, truncated: rows.some(row => row.truncated) };
    });
  }

  async function modelContext(key, entityKey, variableKey, user) {
    return workspace.db.transaction('read', async c => {
      const incident = await workspace.incident(c, key, user), cutoff = await workspace.cutoff(c);
      return (await c.query(`SELECT e.name,av.variable_key,av.evidence_cutoff,av.model_version,av.calibration_status,av.reason_codes,av.uncertainty
        FROM analysis.assessment_versions av JOIN core.entities e ON e.entity_id=av.entity_id
        JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id AND ei.incident_id=$2
        WHERE e.entity_key=$1 AND av.variable_key=$3 AND av.run_mode=$4 AND av.evidence_cutoff<=$5 AND av.rule_version='model-shadow-v1'
        ORDER BY av.evidence_cutoff DESC,av.assessment_id DESC LIMIT 1`,
      [entityKey, incident.incident_id, variableKey, modeOf(incident), cutoff])).rows[0] ?? null;
    });
  }

  async function execute(name, args, { key, user, asOf = null } = {}) {
    workspace.permitted(user, key, ['analyst', 'responder']);
    if (asOf) workspace.permitted(user, key, ['analyst']);
    if (!toolsForRole(user.role).some(tool => tool.name === name)) fail('This assistant function is unavailable.', 403);
    if (name === 'get_picture') {
      const data = await workspace.overview(key, asOf, user);
      const cards = data.cards.filter(card => card.entity_key === args?.entity_key).slice(0, 6);
      return { lines: cards.length ? cards.map(card => `${card.name}, ${card.variable_key}: latest report ${val(card.latest_report)} observed ${when(card.latest_report)}. Evidence is ${card.freshness}${card.comparison ? `; reports show ${card.comparison.kind}` : ''}.`) : ['No tracked picture was found for that place.'],
        widgets: cards.length ? [widget('place_picture', { cutoff: data.cutoff, cards, time_zone: data.time_zone }, cards.flatMap(card => [card.current?.claim_id, card.latest_report?.claim_id].filter(Boolean)))] : [] };
    }
    if (name === 'find_evidence') {
      const query = String(args?.query ?? '').slice(0, 240).trim();
      if (!query) fail('Say what evidence to find.');
      const data = await workspace.evidenceSearch(key, { query, asOf, includeMeaning: true }, user), rows = data.rows.slice(0, 8);
      return { lines: rows.length ? rows.slice(0, 4).map(row => `Report ${row.claim_id}: ${row.name}, ${row.variable_key}, ${val(row)}; observed ${when(row)}; ${row.review_state}.`) : ['No matching evidence was found for this incident and time.'],
        widgets: [widget('evidence_results', { ...data, rows }, rows.map(row => row.claim_id))] };
    }
    if (name === 'compare_reports') {
      const left = Number(args?.left), right = Number(args?.right);
      const data = await workspace.evidenceCompare(key, { left, right, asOf }, user);
      return { lines: [`Reports ${left} and ${right}: ${data.comparison.classification}. ${data.comparison.reason}`], widgets: [widget('claim_comparison', data, [left, right])] };
    }
    if (name === 'get_disagreements') {
      const data = await workspace.overview(key, asOf, user);
      const cards = data.cards.filter(card => card.comparison).slice(0, 20);
      return { lines: cards.length ? cards.slice(0, 6).map(card => `${card.name}, ${card.variable_key}: ${card.comparison.kind.replaceAll('_', ' ')} between reports ${card.comparison.claim_ids.join(' and ')}${card.comparison.pending ? '; review pending' : ''}.`) : ['No reported disagreement or possible state change is visible at this cutoff.'],
        widgets: [widget('disagreements', { cutoff: data.cutoff, cards }, cards.flatMap(card => card.comparison.claim_ids))] };
    }
    if (name === 'trace_connections') {
      const data = await evidenceGraph(key, String(args?.entity_key ?? '').slice(0, 127), user, asOf);
      return { lines: [`${data.entity_key} has ${data.summary.reports} visible reports and ${data.summary.place_links} place relationships in this bounded view at the knowledge cutoff.`],
        widgets: [widget('evidence_graph', data, data.nodes.filter(node => node.kind === 'report').map(node => node.claim_id))] };
    }
    if (name === 'evidence_graph') {
      const data = await evidenceGraph(key, String(args?.entity_key ?? '').slice(0, 127), user, asOf);
      return { lines: [`The network has ${data.summary.reports} visible reports, ${data.summary.places} places and ${data.summary.sources} sources at this knowledge cutoff. ${data.summary.disagrees} overlapping report pairs disagree; ${data.summary.possible_changes} differing pairs may describe change over time. Shared declared origins do not count as independent confirmation.`],
        widgets: [widget('evidence_graph', data, data.nodes.filter(node => node.kind === 'report').map(node => node.claim_id))] };
    }
    if (name === 'get_field_checks') {
      const entityKey = String(args?.entity_key ?? '').slice(0, 127);
      if (user.role === 'responder') {
        const checks = (await workspace.checks(key, user)).filter(check => !entityKey || check.entity_key === entityKey);
        return { lines: checks.length ? checks.slice(0, 5).map(check => `${check.name}: ${check.required_observation}; ${check.reason_codes.map(code => check.reason_descriptions?.[code] ?? code).join(', ')}.`) : ['No open field checks are assigned for that place.'], widgets: [widget('field_checks', { checks, role: 'responder' })] };
      }
      const data = await workspace.tasks(key, user), checks = data.tasks.filter(task => !['resolved', 'cancelled'].includes(task.status) && (!entityKey || task.entity_key === entityKey)).slice(0, 20);
      return { lines: checks.length ? checks.slice(0, 5).map(task => `${task.name}: ${task.required_observation}; ${task.reason_codes.map(code => data.reasons[code] ?? code).join(', ')}.`) : ['There are no open field checks.'],
        widgets: [widget('field_checks', { checks, reasons: data.reasons, role: 'analyst' })] };
    }
    if (name === 'get_model_context') {
      const data = await modelContext(key, String(args?.entity_key ?? '').slice(0, 127), String(args?.variable_key ?? '').slice(0, 127), user);
      return { lines: [data ? `The stored ${data.model_version} analysis for ${data.name}, ${data.variable_key}, used evidence through ${new Date(data.evidence_cutoff).toISOString()}. Calibration: ${data.calibration_status}.` : 'No stored Chronos or freshness-model analysis is available for that place and property.'],
        widgets: data ? [widget('model_context', data)] : [] };
    }
    if (name === 'get_source_gaps') {
      const data = await workspace.sources(key, user), rows = Array.isArray(data) ? data : data.sources ?? [];
      const gaps = rows.filter(row => row.health && !['ok', 'static_archive_no_heartbeat'].includes(row.health)).slice(0, 20);
      return { lines: gaps.length ? gaps.slice(0, 5).map(row => `${row.title}: ${row.health}; last success ${row.last_success_at ?? 'unknown'}.`) : ['No reporting feed gap is identified in the current source-health view.'], widgets: [widget('source_gaps', { sources: gaps })] };
    }
    fail('Unknown assistant function.');
  }

  return { execute, graph, evidenceGraph, ask: options => ask(options, { workspace, ai, execute }) };
}

async function ask({ key, user, question, context = {}, asOf = null, ip = 'staff-assistant' }, { workspace, ai, execute }) {
  workspace.permitted(user, key, ['analyst', 'responder']);
  if (asOf) workspace.permitted(user, key, ['analyst']);
  const q = String(question ?? '').trim().slice(0, 500);
  if (!q) fail('Ask a question.');
  const recent = Array.isArray(context.recent) ? context.recent.slice(-4).map(item => String(item).slice(0, 300)) : [];
  const selected = String(context.entity_key ?? '').slice(0, 127);
  const used = [];
  if (ai?.allowsUserContent) {
    try {
      const out = await ai.tools({ task: 'ask', feature: 'staff_assistant', ip, tools: toolsForRole(user.role),
        system: `You assist a ${user.role} with evidence about one disaster incident. Call a tool for every factual answer. Explain observation time, evidence age, disagreement and missing information separately. Never turn a model candidate, MAY_AFFECT edge, or ASSOCIATED_WITH statistical link into a confirmed condition. Keep the answer short in plain text without Markdown.`,
        prompt: `Incident: ${key}. Selected place key: ${selected || 'none'}. Replay cutoff: ${asOf ?? 'current'}. Recent turns: ${recent.join(' | ')}. Question: ${q}`,
        execute: async (name, args) => {
          const result = await execute(name, args, { key, user, asOf });
          used.push({ name, result });
          return { lines: result.lines };
        }
      });
      if (used.length) {
        const facts = used.flatMap(item => item.result.lines), candidate = String(out.value ?? '').trim()
          .replace(/\*\*/g, '').replace(/^\s*[*-]\s+/gm, '• ');
        const check = validateGrounded(candidate, facts.join(' '), { maxChars: 1200 });
        return { answer: candidate && check.ok ? candidate : facts.join(' '), mode: candidate && check.ok ? 'ai' : 'tools',
          facts, calls: used.map(item => item.name), widgets: used.flatMap(item => item.result.widgets), as_of: asOf };
      }
    } catch { /* The same deterministic functions answer without a model. */ }
  }
  const overview = await workspace.overview(key, asOf, user), lower = q.toLowerCase();
  const entity = overview.entities.find(item => item.entity_key === selected)
    ?? overview.entities.find(item => lower.includes(item.entity_key.toLowerCase()) || lower.includes(item.name.toLowerCase()));
  let name = null, args = {};
  const pair = q.match(/\b(?:reports?|claims?)?\s*(\d{1,12})\s+(?:and|vs\.?|versus|with)\s+(\d{1,12})\b/i);
  if (pair && /compar|disagree|conflict|differ/.test(lower)) { name = 'compare_reports'; args = { left: Number(pair[1]), right: Number(pair[2]) }; }
  else if (/graph|network|visuali[sz]e|map.*(evidence|source|report)/.test(lower)) { name = 'evidence_graph'; args = entity ? { entity_key: entity.entity_key } : {}; }
  else if (/disagree|conflict|differ|state change/.test(lower)) name = 'get_disagreements';
  else if (/check|task|verify|verification/.test(lower)) { name = 'get_field_checks'; args = entity ? { entity_key: entity.entity_key } : {}; }
  else if (/search|find|report|source|evidence/.test(lower) && !/source gap|source health/.test(lower)) { name = 'find_evidence'; args = { query: q }; }
  else if (user.role === 'analyst' && /source gap|source health|feed/.test(lower)) name = 'get_source_gaps';
  else if (user.role === 'analyst' && entity && /model|chronos|forecast|network/.test(lower)) {
    name = 'get_model_context'; args = { entity_key: entity.entity_key,
      variable_key: String(context.variable_key || overview.cards.find(card => card.entity_key === entity.entity_key)?.variable_key || '') };
  }
  else if (entity && /graph|connect|depend|affect|upstream|why.*(flag|check|stale)/.test(lower)) {
    name = 'trace_connections'; args = { entity_key: entity.entity_key };
  }
  else if (entity) { name = 'get_picture'; args = { entity_key: entity.entity_key }; }
  if (!name) return { answer: 'I could not match that question to an evidence lookup. Ask about field checks, disagreements, source gaps, a tracked place, or specific report IDs.',
    mode: 'tools', facts: [], calls: [], widgets: [], as_of: asOf };
  const result = await execute(name, args, { key, user, asOf });
  return { answer: result.lines.join(' '), mode: 'tools', facts: result.lines, calls: [name], widgets: result.widgets, as_of: asOf };
}

export const staffLiveSystem = (role, language) => `You assist a ${role} about one selected disaster incident. Speak in ${language}. Call a tool before every factual answer. Explain what was observed, when it was observed, what is old or disputed, and what should be checked. MAY_AFFECT and ASSOCIATED_WITH edges do not confirm a hazard. Keep spoken answers concise. Every tool also renders a visual widget for the listener.`;
