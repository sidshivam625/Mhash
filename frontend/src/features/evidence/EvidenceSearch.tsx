import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { workspaceApi } from '@/api/workspaceApi';
import { isAbort } from '@/api/http';
import type { ComparisonResponse, Overview, SearchHit, SearchResponse } from '@/api/types/workspace';
import { ReviewBadge } from '@/components/badges';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { formatWhen } from '@/lib/time';
import { meaningOnlyCount, scopeLabel, variableName } from '@/lib/evidence';
import { useSession } from '@/state/SessionContext';

const relationLabel: Record<string, string> = {
  direct_contradiction: 'Reports disagree', possible_state_change: 'Possible change over time',
  spatial_mismatch: 'Different places or directions', semantic_mismatch: 'Different properties',
  numerical_discrepancy: 'Numeric difference', compatible: 'Values are compatible', unresolved: 'Comparison unresolved'
};

function ReportCard({ hit, overview, onSelect, selected, onRelated }: {
  hit: SearchHit; overview: Overview; onSelect?: () => void; selected?: boolean; onRelated?: () => void;
}) {
  const { bootstrap } = useSession();
  const at = (value: string | null) => formatWhen(value, overview.time_zone, overview.cutoff);
  const matched = hit.matched_by?.filter(m => m !== 'recent') ?? [];
  return <article className={`evidence-result${selected ? ' evidence-result--selected' : ''}`}>
    <div className="row row--between evidence-result__heading">
      <div><strong>{hit.name}</strong><span className="hint"> · {variableName(bootstrap, hit.variable_key)}</span></div>
      <ReviewBadge state={hit.review_state} small />
    </div>
    <p className="evidence-result__value">{hit.value_text ?? hit.value_num ?? 'Unknown'}{hit.unit_key ? ` ${hit.unit_key}` : ''}</p>
    <p className="evidence-result__passage">{hit.passage_kind === 'structured_summary' && <span className="hint">From typed fields: </span>}{hit.passage}</p>
    <p className="hint">{hit.source} · {hit.publisher} · Evidence #{hit.claim_id}{hit.scope_key ? ` · ${scopeLabel(hit.scope_key)}` : ''}</p>
    <p className="hint">Observed {at(hit.observed_end)} · Received {at(hit.scenario_received_at ?? hit.ingested_at)}</p>
    {matched.length > 0 && <p className="hint">Found by {matched.map(m => m === 'lexical' ? 'word match' : m === 'semantic' ? 'similar meaning' : 'source reference').join(' + ')}</p>}
    {hit.relationship_to_source && <p className="evidence-result__relationship">{hit.relationship_to_source}</p>}
    <div className="row evidence-result__actions">
      {onSelect && <Button small variant={selected ? 'secondary' : 'quiet'} onClick={onSelect}>{selected ? 'Remove from comparison' : 'Add to comparison'}</Button>}
      {onRelated && <Button small variant="quiet" onClick={onRelated}>Find related reports →</Button>}
    </div>
  </article>;
}

export function EvidenceSearch({ overview }: { overview: Overview }) {
  const key = overview.incident.incident_key;
  const [input,setInput] = useState('');
  const [meaning,setMeaning] = useState(false);
  const [result,setResult] = useState<SearchResponse | null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [selected,setSelected] = useState<SearchHit[]>([]);
  const [comparison,setComparison] = useState<ComparisonResponse | null>(null);
  const [compareError,setCompareError] = useState('');
  const active=useRef<AbortController | null>(null);

  const search=useCallback(async (query: string, options: {relatedId?: number; meaning?: boolean} = {}) => {
    active.current?.abort();
    const controller=new AbortController();active.current=controller;
    setLoading(true);setError('');setResult(null);setSelected([]);setComparison(null);
    try {
      const next=options.relatedId
        ? await workspaceApi.relatedEvidence(key,options.relatedId,null,controller.signal)
        : await workspaceApi.searchEvidence(key,query,options.meaning??false,null,controller.signal);
      setResult(next);
    } catch (err) {if(!isAbort(err)) setError(err instanceof Error ? err.message : 'Search failed.');}
    finally {if(active.current===controller) setLoading(false);}
  },[key]);

  useEffect(() => {setResult(null);setSelected([]);setComparison(null);setError('');return () => active.current?.abort();},[key]);
  const submit=(event:FormEvent) => {event.preventDefault();if(input.trim())void search(input,{meaning});};
  const toggle=(hit:SearchHit) => setSelected(current => current.some(row=>row.claim_id===hit.claim_id)
    ? current.filter(row=>row.claim_id!==hit.claim_id) : current.length<2 ? [...current,hit] : [current[current.length-1]!,hit]);
  const compare=async () => {
    if(selected.length!==2)return;
    setCompareError('');setComparison(null);
    try {setComparison(await workspaceApi.compareEvidence(key,selected[0]!.claim_id,selected[1]!.claim_id));}
    catch(err){setCompareError(err instanceof Error?err.message:'Comparison failed.');}
  };

  return <div className="stack">
    <form className="evidence-search-form" onSubmit={submit}>
      <label htmlFor="evidence-query">Search report wording or places</label>
      <div className="row">
        <input id="evidence-query" className="input" type="search" maxLength={240} value={input}
          onChange={event=>setInput(event.target.value)} placeholder="Try: eastbound bridge approach closed" />
        <Button type="submit" disabled={loading || !input.trim()}>Search</Button>
      </div>
      <label className="evidence-meaning"><input type="checkbox" checked={meaning} onChange={event=>setMeaning(event.target.checked)} /> Include similar meaning (Vertex)</label>
      <p className="hint">Search runs when submitted. Similarity is a way to find candidates; it does not verify a report.</p>
      <details className="evidence-search-explainer"><summary>How is this different from word search?</summary>
        <p>Word search looks for the query text and close spellings in PostgreSQL. With Vertex selected, the query is also compared with precomputed passage embeddings, which can surface different wording or another language. “Find related” uses the chosen report's stored embedding and source references. The comparison step then checks place, direction, value, and time; similarity alone never decides whether reports agree.</p>
      </details>
    </form>
    {overview.incident.data_mode==='synthetic' && <div className="row evidence-examples" aria-label="Example searches">
      {['Road R12 bridge approach closed','eastbound crossing shut by water','Rod R12 bridge aproach','पूर्व दिशा वाला पुल मार्ग बंद'].map(example =>
        <button className="chip" type="button" key={example} onClick={() => {setInput(example);void search(example,{meaning});}}>{example}</button>)}
    </div>}
    {!result && !loading && !error && <p className="hint">Enter a phrase or choose an example to see its source, time, review state, and related reports.</p>}
    {error && <Notice tone="warn">{error} <button type="button" onClick={()=>void search(input,{meaning})}>Retry</button></Notice>}
    {loading && <p role="status" className="hint">Searching reports…</p>}
    {result && <>
      <div className="row row--between">
        <strong>{result.source_claim_id ? `Related to evidence #${result.source_claim_id}` : result.query ? `Results for “${result.query}”` : 'Recent searchable reports'}</strong>
        <span className="hint">{result.rows.length} shown · word search covers full incident</span>
      </div>
      {result.semantic_state==='disabled' && result.query && <Notice tone="info">Word search is available. Similar-meaning search requires the configured Vertex connection and permission to send search text.</Notice>}
      {result.semantic_state==='unavailable' && <Notice tone="info">Vertex is temporarily unavailable. These are word matches only; try similar meaning again later.</Notice>}
      {result.semantic_state==='unindexed' && <Notice tone="info">Similar-meaning search has no indexed passages for this selection yet. Word matches remain available.</Notice>}
      {result.semantic_state==='available' && result.rows.length>0 && <p className="hint">{meaningOnlyCount(result.rows)} of the shown candidates came from similar meaning without a word or source-reference match. These may still describe a different direction, time, or value; inspect before comparing.</p>}
      {result.rows.length===0 ? <EmptyState title="No matching reports">Try a place name, a shorter phrase, or another wording.</EmptyState>
        : <div className="evidence-results">{result.rows.map(hit=><ReportCard key={hit.claim_id} hit={hit} overview={overview}
          selected={selected.some(row=>row.claim_id===hit.claim_id)} onSelect={()=>toggle(hit)} onRelated={()=>void search('',{relatedId:hit.claim_id})} />)}</div>}
    </>}
    {selected.length>0 && <section className="evidence-compare-panel" aria-label="Selected reports for comparison">
      <div className="row row--between"><strong>Compare reports ({selected.length}/2)</strong><Button small disabled={selected.length!==2} onClick={()=>void compare()}>Compare selected</Button></div>
      <p className="hint">{selected.map(row=>`Evidence #${row.claim_id}: ${row.name}`).join(' · ')}</p>
      {compareError && <Notice tone="warn">{compareError}</Notice>}
      {comparison && <>
        <Notice tone={comparison.comparison.classification==='direct_contradiction'?'warn':'info'}>
          <strong>{relationLabel[comparison.comparison.classification] ?? comparison.comparison.classification}.</strong> {comparison.comparison.reason}
          {comparison.comparison.provenance && <> {comparison.comparison.provenance}</>}
        </Notice>
        <div className="evidence-comparison-grid">
          <div><h3>Report A</h3><ReportCard hit={comparison.left} overview={overview} /></div>
          <div><h3>Report B</h3><ReportCard hit={comparison.right} overview={overview} /></div>
        </div>
        <p className="hint">Rule {comparison.comparison.rule_version} · Compared using evidence visible at {formatWhen(comparison.cutoff,overview.time_zone,overview.cutoff)}.</p>
      </>}
    </section>}
  </div>;
}
