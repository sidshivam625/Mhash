import { Link } from 'react-router-dom';
import type { AssistantWidget } from '@/api/assistantApi';
import type { Card, ComparisonResponse, FieldCheck, SearchResponse, VerificationTask } from '@/api/types/workspace';
import type { EvidenceGraph } from '@/api/types/graph';
import { GraphCanvas } from './GraphCanvas';

type GraphNode = { id: number; label: string; claim_id?: number | null; variable_key?: string | null; value?: string | number | null; observed_end?: string | null };
type GraphEdge = { id: number; from: number; to: number; type: string; method: string; quality_status: string };
type GraphData = { entity_key: string; cutoff: string; nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean };
const time = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? <time dateTime={value!}>{date.toISOString()}</time> : 'time unknown';
};
const value = (item: { value_text?: string | null; value_num?: number | null } | null | undefined) => item?.value_text ?? item?.value_num ?? 'unknown';

export function WidgetRenderer({ widget, onAsk }: { widget: AssistantWidget; onAsk: (question: string, entityKey?: string) => void }) {
  if (widget.type === 'evidence_graph') {
    const data = widget.data as EvidenceGraph;
    return <section className="assistant-widget" aria-label="Evidence network"><h3>Evidence network <small>as known {time(data.cutoff)}</small></h3>
      <GraphCanvas graph={data} onAsk={onAsk} /><Link to="/graph">Open full network →</Link></section>;
  }
  if (widget.type === 'place_picture') {
    const data = widget.data as { cutoff: string; cards: Card[] };
    return <section className="assistant-widget" aria-label="Place evidence picture"><h3>Place picture <small>as known {time(data.cutoff)}</small></h3>
      <div className="assistant-widget-grid">{data.cards.map(card => <article key={`${card.entity_key}:${card.variable_key}:${card.scope_key}`} className="assistant-mini-card">
        <strong>{card.name} · {card.variable_key}</strong><p>Latest report: {value(card.latest_report)} · observed {time(card.latest_report?.observed_end)}</p>
        <p>Evidence: {card.freshness}{card.comparison ? ` · ${card.comparison.kind.replaceAll('_', ' ')}` : ''}</p>
        <button type="button" className="link-button" onClick={() => onAsk(`Show graph connections for ${card.name}`, card.entity_key)}>Trace connections →</button>
      </article>)}</div></section>;
  }
  if (widget.type === 'evidence_results') {
    const data = widget.data as SearchResponse;
    return <section className="assistant-widget" aria-label="Evidence search results"><h3>Evidence matches <small>{data.semantic_state === 'available' ? 'word and meaning search' : 'word search'}</small></h3>
      {data.rows.length ? <ol className="assistant-result-list">{data.rows.map(hit => <li key={hit.claim_id}>
        <strong>#{hit.claim_id} · {hit.name} · {hit.variable_key}</strong> <span>{value(hit)} · {hit.review_state}</span>
        <p>{hit.passage_kind === 'structured_summary' ? 'Summary from typed fields: ' : 'Source passage: '}{hit.passage}</p>
        <small>{hit.source} · observed {time(hit.observed_end)} · received {time(hit.scenario_received_at ?? hit.ingested_at)}</small>
        <button type="button" className="link-button" onClick={() => onAsk(`Find evidence related to ${hit.name}`, hit.entity_key)}>Explore this place →</button>
      </li>)}</ol> : <p>No matching reports at this cutoff.</p>}</section>;
  }
  if (widget.type === 'claim_comparison') {
    const data = widget.data as ComparisonResponse;
    return <section className="assistant-widget" aria-label="Report comparison"><h3>{data.comparison.classification.replaceAll('_', ' ')}</h3><p>{data.comparison.reason}</p>
      <div className="assistant-widget-grid">{[data.left, data.right].map(hit => <article className="assistant-mini-card" key={hit.claim_id}>
        <strong>Report #{hit.claim_id} · {hit.name}</strong><p>{hit.variable_key}: {value(hit)}</p><p>{hit.passage}</p>
        <small>Observed {time(hit.observed_end)} · {hit.source} · {hit.review_state}</small>
      </article>)}</div></section>;
  }
  if (widget.type === 'disagreements') {
    const data = widget.data as { cutoff: string; cards: Card[] };
    return <section className="assistant-widget" aria-label="Reported disagreements"><h3>Reported disagreements <small>as known {time(data.cutoff)}</small></h3>
      {data.cards.length ? <ol className="assistant-result-list">{data.cards.map(card => <li key={`${card.entity_key}:${card.variable_key}:${card.scope_key}`}>
        <strong>{card.name} · {card.variable_key}</strong><p>{card.comparison?.kind.replaceAll('_', ' ')} between reports {card.comparison?.claim_ids.join(' and ')}. {card.comparison?.pending ? 'Review pending.' : 'Reviewed evidence.'}</p>
        <button type="button" className="link-button" onClick={() => onAsk(`Compare reports ${card.comparison?.claim_ids[0]} and ${card.comparison?.claim_ids[1]}`, card.entity_key)}>Compare reports →</button>
      </li>)}</ol> : <p>No disagreement or possible state change was found at this cutoff.</p>}</section>;
  }
  if (widget.type === 'focused_graph') {
    const data = widget.data as GraphData, nodes = new Map(data.nodes.map(node => [node.id, node]));
    return <section className="assistant-widget" aria-label={`Focused graph for ${data.entity_key}`}><h3>Connections around {data.entity_key} <small>as known {time(data.cutoff)}</small></h3>
      {data.edges.length ? <ol className="assistant-graph">{data.edges.slice(0, 18).map(edge => <li key={edge.id}>
        <span className="assistant-graph-node">{nodes.get(edge.from)?.label ?? 'Unknown node'}{nodes.get(edge.from)?.variable_key && <small> · {nodes.get(edge.from)?.variable_key}: {nodes.get(edge.from)?.value ?? 'unknown'} · observed {time(nodes.get(edge.from)?.observed_end)}</small>}</span>
        <span className="assistant-graph-edge">{edge.type.replaceAll('_', ' ')} →</span>
        <span className="assistant-graph-node">{nodes.get(edge.to)?.label ?? 'Unknown node'}{nodes.get(edge.to)?.variable_key && <small> · {nodes.get(edge.to)?.variable_key}: {nodes.get(edge.to)?.value ?? 'unknown'} · observed {time(nodes.get(edge.to)?.observed_end)}</small>}</span>
        <small>{edge.quality_status} · {edge.method}</small>
      </li>)}</ol> : <p>No visible relationship path has been recorded yet.</p>}
      {data.truncated && <p className="hint">This view is limited to a focused neighborhood.</p>}</section>;
  }
  if (widget.type === 'field_checks') {
    const data = widget.data as { role: 'analyst' | 'responder'; checks: (FieldCheck | VerificationTask)[]; reasons?: Record<string, string> };
    return <section className="assistant-widget" aria-label="Field checks"><h3>Checks needing an observation</h3>
      {data.checks.length ? <ol className="assistant-result-list">{data.checks.slice(0, 12).map(check => <li key={check.task_id}>
        <strong>{check.name} · task #{check.task_id}</strong><p>{check.required_observation}</p>
        {'reason_codes' in check && <small>{check.reason_codes.map(code => data.reasons?.[code] ?? ('reason_descriptions' in check ? check.reason_descriptions[code] : undefined) ?? code).join(' · ')}</small>}
        <Link to={data.role === 'responder' ? '/field/tasks' : '/review'}>Open {data.role === 'responder' ? 'my tasks' : 'review queue'} →</Link>
      </li>)}</ol> : <p>No open checks were found.</p>}</section>;
  }
  if (widget.type === 'model_context') {
    const data = widget.data as { name: string; variable_key: string; evidence_cutoff: string; model_version: string; calibration_status: string; uncertainty?: { model?: { sources?: { source: string; still_applies_now?: number | null; forecast?: Record<string, { median: number; p10_p90?: number[] }> | null; forecast_unit?: string | null }[] } } };
    return <section className="assistant-widget" aria-label="Candidate model context"><h3>Model context · {data.name}</h3>
      <p>{data.variable_key} · evidence cutoff {time(data.evidence_cutoff)}</p>
      <p>Candidate analysis: {data.model_version} · calibration {data.calibration_status}. Read beside observed evidence and rule-based freshness.</p>
      {data.uncertainty?.model?.sources?.length ? <ul>{data.uncertainty.model.sources.slice(0, 8).map((source, index) =>
        <li key={`${source.source}:${index}`}>{source.source}: candidate applicability {source.still_applies_now == null ? 'unavailable' : `${Math.round(source.still_applies_now * 100)}%`}
          {source.forecast && <ul>{Object.entries(source.forecast).map(([horizon, point]) => <li key={horizon}>{horizon} forecast: median {point.median}{source.forecast_unit ? ` ${source.forecast_unit}` : ''}{point.p10_p90?.length === 2 ? ` · model range ${point.p10_p90.join('–')}` : ''}</li>)}</ul>}
        </li>)}</ul> : null}</section>;
  }
  if (widget.type === 'source_gaps') {
    const data = widget.data as { sources: { dataset_key: string; title: string; health: string; last_success_at: string | null }[] };
    return <section className="assistant-widget" aria-label="Reporting gaps"><h3>Reporting gaps</h3>
      {data.sources.length ? <ul>{data.sources.map(source => <li key={source.dataset_key}>{source.title}: {source.health} · last success {time(source.last_success_at)}</li>)}</ul> : <p>No source gap is identified in this view.</p>}</section>;
  }
  return <section className="assistant-widget"><p>This widget type is unavailable in this version.</p></section>;
}
