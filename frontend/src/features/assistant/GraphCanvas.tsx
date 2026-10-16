import { useId, useMemo, useState } from 'react';
import type { EvidenceGraph, EvidenceGraphNode } from '@/api/types/graph';
import { graphLayout } from '@/lib/graphLayout';
import './graph.css';

const W = 920, H = 580;
const time = (value?: string | null) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleString() : 'Unknown';
const readable = (text: string) => text.replaceAll('_', ' ').toLowerCase();
const relation = (type: string) => ({ ABOUT: 'Reports about this place', FROM: 'Published by this source',
  DISAGREES: 'Overlapping reports disagree', MATCHING_REPORTS: 'Overlapping reports match',
  POSSIBLE_CHANGE: 'Different observations may show a change', SHARED_DECLARED_ORIGIN: 'Shared declared origin; independence unverified',
  MAY_AFFECT: 'May affect; not a confirmed effect', DEPENDS_ON: 'Depends on' }[type] ?? readable(type));

export function GraphCanvas({ graph, onAsk }: { graph: EvidenceGraph; onAsk?: (question: string, entityKey?: string) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(true);
  const [showReports, setShowReports] = useState(true);
  const [showComparisons, setShowComparisons] = useState(true);
  const [zoom, setZoom] = useState(1);
  const pickerId = useId();
  const nodes = useMemo(() => graph.nodes.filter(node => (showSources || node.kind !== 'source') && (showReports || node.kind !== 'report')), [graph, showSources, showReports]);
  const visible = useMemo(() => new Set(nodes.map(node => node.id)), [nodes]);
  const edges = useMemo(() => graph.edges.filter(edge => visible.has(edge.from) && visible.has(edge.to) &&
    (showComparisons || !['DISAGREES', 'MATCHING_REPORTS', 'POSSIBLE_CHANGE', 'SHARED_DECLARED_ORIGIN'].includes(edge.type))), [graph, visible, showComparisons]);
  const layout = useMemo(() => graphLayout(nodes, edges, W, H), [nodes, edges]);
  const frame = useMemo(() => {
    const points = [...layout.values()];
    if (!points.length) return { x: 0, y: 0, width: W, height: H };
    const left = Math.min(...points.map(point => point.x)), right = Math.max(...points.map(point => point.x));
    const top = Math.min(...points.map(point => point.y)), bottom = Math.max(...points.map(point => point.y));
    const width = Math.max(300, right - left + 120) / zoom, height = Math.max(300, bottom - top + 120) / zoom;
    return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
  }, [layout, zoom]);
  const selected = nodes.find(node => node.id === selectedId) ?? nodes.find(node => node.focus) ?? nodes.find(node => node.kind === 'place') ?? null;
  const neighbors = selected ? edges.filter(edge => edge.from === selected.id || edge.to === selected.id).slice(0, 18) : [];
  const byId = new Map(nodes.map(node => [node.id, node]));

  return <div className="egraph">
    <div className="egraph-summary" aria-label="Network summary">
      <span><strong>{graph.summary.reports}</strong> reports</span><span><strong>{graph.summary.places}</strong> places</span>
      <span><strong>{graph.summary.sources}</strong> sources</span><span><strong>{graph.summary.new_reports}</strong> recent arrivals</span>
      <span><strong>{graph.summary.disagrees}</strong> disagreements</span><span><strong>{graph.summary.possible_changes}</strong> possible changes</span>
    </div>
    <p className="hint">Knowledge cutoff: {time(graph.cutoff)}. Recent means received within {graph.summary.new_window_hours} hours before that cutoff. Lines describe evidence relationships, not confirmed conditions.</p>
    <div className="egraph-toolbar" aria-label="Network controls">
      <label htmlFor={pickerId}>Inspect node</label><select id={pickerId} className="select egraph-picker" value={selected?.id ?? ''} onChange={event => setSelectedId(event.target.value)}>
        {nodes.map(node => <option key={node.id} value={node.id}>{node.kind}: {node.label}</option>)}
      </select>
      <label><input type="checkbox" checked={showReports} onChange={event => setShowReports(event.target.checked)} /> Reports</label>
      <label><input type="checkbox" checked={showSources} onChange={event => setShowSources(event.target.checked)} /> Sources</label>
      <label><input type="checkbox" checked={showComparisons} onChange={event => setShowComparisons(event.target.checked)} /> Report comparisons</label>
      <span className="egraph-zoom"><button type="button" onClick={() => setZoom(value => Math.max(.7, value - .2))} aria-label="Zoom out">−</button>
        <span>{Math.round(zoom * 100)}%</span><button type="button" onClick={() => setZoom(value => Math.min(1.8, value + .2))} aria-label="Zoom in">+</button></span>
    </div>
    {nodes.length ? <div className="egraph-stage">
      <svg className="egraph-svg" viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`} role="img" aria-label="Evidence relationship network; choose a node to inspect it">
        <g>
          {edges.map((edge, index) => { const from = layout.get(edge.from), to = layout.get(edge.to); if (!from || !to) return null;
            return <line key={`${edge.from}:${edge.to}:${edge.type}:${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
              className={`egraph-line ${['DISAGREES', 'POSSIBLE_CHANGE'].includes(edge.type) ? 'egraph-line--alert' : ''} ${edge.type === 'SHARED_DECLARED_ORIGIN' ? 'egraph-line--origin' : ''}`}><title>{relation(edge.type)}</title></line>; })}
          {nodes.map(node => { const point = layout.get(node.id)!; const active = selected?.id === node.id;
            return <g key={node.id} className={`egraph-node egraph-node--${node.kind}${active ? ' egraph-node--selected' : ''}`} transform={`translate(${point.x} ${point.y})`}
              role="button" tabIndex={0} aria-label={`${node.kind}: ${node.label}${node.is_new ? ', recently received' : ''}`}
              onClick={() => setSelectedId(node.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedId(node.id); } }}>
              <circle r={node.kind === 'place' ? 19 : node.kind === 'source' ? 12 : 10} />
              {node.is_new && <circle className="egraph-new-ring" r={18} />}
              {(node.kind === 'place' || active) && <text y={node.kind === 'place' ? 36 : 29} textAnchor="middle">{node.label.slice(0, 30)}</text>}
              <title>{node.label}</title>
            </g>; })}
        </g>
      </svg>
      <aside className="egraph-detail" aria-live="polite">
        {selected && <><p className="egraph-kind">{selected.kind}{selected.is_new ? ' · Recently received' : ''}</p><h4>{selected.label}</h4>
          {selected.kind === 'report' && <><p>Report #{selected.claim_id} · {selected.review_state ?? 'review unknown'}</p>
            <dl><dt>Observed from</dt><dd>{time(selected.observed_start)}</dd><dt>Observed until</dt><dd>{time(selected.observed_end)}</dd><dt>Received</dt><dd>{time(selected.received_at)}</dd><dt>Source</dt><dd>{selected.source ?? 'Unknown'}</dd></dl>
            {selected.note && <p>{selected.note}</p>}</>}
          {selected.kind === 'place' && <p>{selected.entity_type ? readable(selected.entity_type) : 'Tracked place'}</p>}
          {selected.kind === 'source' && <p>Publisher: {selected.publisher ?? 'Unknown'}</p>}
          <h5>Connections in this view</h5><ul>{neighbors.length ? neighbors.map((edge, index) => {
            const other: EvidenceGraphNode | undefined = byId.get(edge.from === selected.id ? edge.to : edge.from);
            return <li key={`${edge.type}:${index}`}><strong>{relation(edge.type)}</strong> · {other?.label ?? 'Unknown'}{edge.quality_status ? ` · ${readable(edge.quality_status)}` : ''}</li>;
          }) : <li>No visible connection.</li>}</ul>
          {onAsk && selected.entity_key && <button type="button" className="link-button" onClick={() => onAsk(`What do we know about ${selected.label}?`, selected.entity_key)}>Ask about this place →</button>}
        </>}
      </aside>
    </div> : <p>No evidence network is visible at this cutoff.</p>}
    <div className="egraph-legend"><span><i className="egraph-key egraph-key--place" /> Place</span><span><i className="egraph-key egraph-key--report" /> Report</span><span><i className="egraph-key egraph-key--source" /> Source</span><span><i className="egraph-key egraph-key--alert" /> Disagreement or possible change</span></div>
    {graph.truncated && <p className="hint">This network shows a bounded selection of flagged pairs and recent reports. The full incident ledger may contain more reports.</p>}
    <details><summary>Relationship list for screen readers</summary><ul>{edges.map((edge, index) => <li key={index}>{byId.get(edge.from)?.label ?? edge.from} — {relation(edge.type)} — {byId.get(edge.to)?.label ?? edge.to}</li>)}</ul></details>
  </div>;
}
