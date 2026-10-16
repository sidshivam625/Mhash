import { compareClaims, fuseResults } from './evidence-comparison.js';
import { fail } from '../validation.js';

const cache = new Map();
const CACHE_MS = 15 * 60 * 1000;
// A conservative first-slice floor. Recalibrate against broader labeled data before scaling.
const MIN_SEMANTIC_SCORE = 0.60;
const normalize = row => ({...row,claim_id:Number(row.claim_id),record_id:Number(row.record_id),
  verified_origin_id:row.verified_origin_id===null?null:Number(row.verified_origin_id)});
const SELECT = `SELECT c.claim_id,c.record_id,e.entity_key,e.name,e.entity_type,c.variable_key,c.scope_key,
  c.value_num,c.value_text,c.unit_key,c.observed_start,c.observed_end,r.ingested_at,r.scenario_received_at,
  d.title AS source,o.name AS publisher,d.source_url,rs.review_state,c.verified_origin_id,vo.origin_key AS verified_origin_key,c.declared_origin_key,
  p.passage,p.passage_kind,p.language_code`;
const FROM = ` FROM analysis.search_passages p
  JOIN analysis.claims c USING(claim_id)
  JOIN core.records_known_at($1,$2) r ON r.record_id=c.record_id
  JOIN core.record_incidents ri ON ri.record_id=r.record_id
  JOIN core.entities e ON e.entity_id=c.entity_id
  JOIN core.entity_incidents ei ON ei.entity_id=e.entity_id
  JOIN core.datasets d ON d.dataset_id=r.dataset_id
  JOIN core.organizations o ON o.org_id=d.publisher_org_id
  LEFT JOIN analysis.origins vo ON vo.origin_id=c.verified_origin_id
  JOIN analysis.claim_review_state_at($2) rs ON rs.claim_id=c.claim_id`;
const FILTER = ` WHERE ei.incident_id=$3 AND ri.incident_id=$3 AND c.claim_kind='observation'
    AND (c.observed_end IS NULL OR c.observed_end<=$2)`;

function validateQuery(query) {
  if (typeof query !== 'string' || query.length > 240) fail('Search text must be at most 240 characters.');
  return query.trim();
}

export async function queryEmbedding(ai, query) {
  if (!ai?.external || !ai?.allowsUserContent || !ai?.modelFor('embedding')) return null;
  const model=ai.modelFor('embedding'), key=`${model}:${query.toLocaleLowerCase()}`;
  const cached=cache.get(key);
  if (cached && cached.until>Date.now()) return cached.value;
  try {
    const out=await ai.embed({text:query,taskType:'RETRIEVAL_QUERY',ip:'evidence-search',feature:'evidence_search'});
    const value={vector:out.value,model};
    if (cache.size>=100) cache.delete(cache.keys().next().value);
    cache.set(key,{value,until:Date.now()+CACHE_MS});
    return value;
  } catch { return null; } // Indexed lexical retrieval must still work when Vertex is unavailable.
}

/** The caller has already checked incident authorization and resolved the knowledge cutoff. */
export async function searchPassages(c,{mode,incidentId,cutoff,query,ai,includeMeaning=false,precomputedEmbedding=undefined,limit=30,sourceClaimId=null}) {
  const q=validateQuery(query);
  if (!q && sourceClaimId===null) {
    const rows=(await c.query(`${SELECT}${FROM}${FILTER} ORDER BY c.observed_end DESC NULLS LAST,c.claim_id DESC LIMIT $4`,[mode,cutoff,incidentId,limit])).rows.map(normalize);
    return {rows:rows.map(r=>({...r,matched_by:['recent']})),semantic_state:'not_requested',query:''};
  }
  let embedded=null, source=null;
  if (sourceClaimId!==null) {
    source=(await c.query(`${SELECT}${FROM}${FILTER} AND c.claim_id=$4`,[mode,cutoff,incidentId,sourceClaimId])).rows.map(normalize)[0];
    if (!source) fail('This report is not visible in the selected incident and time.',404);
    const match=(await c.query(`SELECT embedding,model_id FROM analysis.passage_embeddings pe
      JOIN analysis.search_passages p USING(claim_id)
      WHERE pe.claim_id=$1 AND pe.text_hash=p.text_hash AND pe.model_id=$2`,[sourceClaimId,ai?.modelFor('embedding')??''])).rows[0];
    if (match) embedded={vector:match.embedding,model:match.model_id};
  } else if(includeMeaning) embedded=precomputedEmbedding===undefined?await queryEmbedding(ai,q):precomputedEmbedding;
  const words=(source?.passage ?? q).slice(0,240);
  const lexical=(await c.query(`${SELECT}${FROM}${FILTER} AND (
      p.search_vector @@ websearch_to_tsquery('simple',$4)
      OR p.passage ILIKE '%'||$4||'%'
      OR e.name ILIKE '%'||$4||'%'
      OR d.title ILIKE '%'||$4||'%'
      OR word_similarity($4,p.passage)>0.38)
    ORDER BY (CASE WHEN lower(e.name)=lower($4) THEN 4 ELSE 0 END
      + ts_rank_cd(p.search_vector,websearch_to_tsquery('simple',$4))*4
      + word_similarity($4,p.passage)
      + CASE WHEN p.passage ILIKE '%'||$4||'%' THEN 2 ELSE 0 END) DESC,
      c.observed_end DESC NULLS LAST LIMIT 80`,[mode,cutoff,incidentId,words])).rows.map(normalize);
  let semantic=[];
  if (embedded) {
    semantic=(await c.query(`${SELECT},analysis.cosine_similarity(pe.embedding,$5::real[]) AS semantic_score
      ${FROM} JOIN analysis.passage_embeddings pe ON pe.claim_id=p.claim_id
      AND pe.text_hash=p.text_hash AND pe.model_id=$4
      AND pe.dimensions=cardinality($5::real[])
      ${FILTER}
      AND analysis.cosine_similarity(pe.embedding,$5::real[]) >= ${MIN_SEMANTIC_SCORE}
      ORDER BY semantic_score DESC NULLS LAST LIMIT 80`,
      [mode,cutoff,incidentId,embedded.model,embedded.vector])).rows.map(normalize);
  }
  let provenance=[];
  const originKey=source?.verified_origin_key??source?.declared_origin_key;
  if(originKey) provenance=(await c.query(`${SELECT}${FROM}${FILTER}
    AND (c.declared_origin_key=$4 OR vo.origin_key=$4)
    ORDER BY c.observed_end DESC NULLS LAST LIMIT 80`,[mode,cutoff,incidentId,originKey])).rows.map(normalize);
  const related=fuseResults(lexical,semantic,limit,sourceClaimId,provenance)
    .filter(row=>!source || (row.entity_key===source.entity_key && row.variable_key===source.variable_key))
    .map(row=>({...row,relationship_to_source:source?relationship(source,row):null}));
  let hasIndexedPassages=semantic.length>0;
  if(embedded && !hasIndexedPassages) {
    hasIndexedPassages=(await c.query(`SELECT EXISTS(
      SELECT 1 FROM analysis.passage_embeddings pe
      JOIN analysis.search_passages p USING(claim_id)
      JOIN analysis.claims c USING(claim_id)
      JOIN core.records_known_at($1,$2) r ON r.record_id=c.record_id
      JOIN core.record_incidents ri ON ri.record_id=r.record_id
      WHERE ri.incident_id=$3 AND pe.model_id=$4 AND pe.text_hash=p.text_hash
      LIMIT 1) AS present`,[mode,cutoff,incidentId,embedded.model])).rows[0]?.present===true;
  }
  return {
    rows:related,
    semantic_state:!embedded?(sourceClaimId!==null?'unindexed':!includeMeaning?'not_requested':ai?.external && ai?.allowsUserContent?'unavailable':'disabled')
      :hasIndexedPassages?'available':'unindexed',
    query:source?.passage ?? q,
    source_claim_id:sourceClaimId
  };
}

function relationship(source,row) {
  if(source.scope_key!==row.scope_key)
    return 'Similar wording, different place scope; compare directions or sections before drawing a conclusion';
  if(source.verified_origin_id && source.verified_origin_id===row.verified_origin_id)
    return 'Same verified upstream origin';
  if((source.verified_origin_key && source.verified_origin_key===row.declared_origin_key)
    || (row.verified_origin_key && row.verified_origin_key===source.declared_origin_key)
    || (source.declared_origin_key && source.declared_origin_key===row.declared_origin_key))
    return 'Source-declared shared origin; not independently verified';
  if(source.passage.trim().toLocaleLowerCase()===row.passage.trim().toLocaleLowerCase())
    return 'Identical wording; upstream origin not established';
  return 'Related wording; upstream origin not established';
}

export async function comparePassages(c,{mode,incidentId,cutoff,leftId,rightId}) {
  if (!Number.isSafeInteger(leftId) || !Number.isSafeInteger(rightId) || leftId<=0 || rightId<=0 || leftId===rightId)
    fail('Choose two different reports.');
  const rows=(await c.query(`${SELECT}${FROM}${FILTER} AND c.claim_id=ANY($4::bigint[])`,
    [mode,cutoff,incidentId,[leftId,rightId]])).rows.map(normalize);
  if (rows.length!==2) fail('Both reports must be visible in the selected incident and time.',404);
  const left=rows.find(r=>r.claim_id===leftId),right=rows.find(r=>r.claim_id===rightId);
  return {left,right,comparison:compareClaims(left,right),cutoff};
}
