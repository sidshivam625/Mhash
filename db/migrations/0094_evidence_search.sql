-- module: evidence_search
-- requires: workspace,sim
-- Search text is derived from immutable records and claims. It is never evidence itself.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE analysis.search_passages (
  claim_id bigint PRIMARY KEY REFERENCES analysis.claims,
  passage text NOT NULL CHECK (length(passage) BETWEEN 1 AND 4000),
  passage_kind text NOT NULL CHECK (passage_kind IN ('quoted_passage','report_text','report_note','structured_summary')),
  language_code text NOT NULL DEFAULT 'und',
  text_hash text GENERATED ALWAYS AS (md5(passage)) STORED,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', passage)) STORED
);
CREATE INDEX search_passages_fts ON analysis.search_passages USING gin(search_vector);
CREATE INDEX search_passages_trgm ON analysis.search_passages USING gin(passage gin_trgm_ops);
COMMENT ON TABLE analysis.search_passages IS
  'One searchable excerpt per claim. A structured_summary is generated from fields, never presented as a source quotation.';

CREATE TABLE analysis.passage_embeddings (
  claim_id bigint NOT NULL REFERENCES analysis.search_passages,
  model_id text NOT NULL,
  text_hash text NOT NULL,
  dimensions integer NOT NULL CHECK (dimensions BETWEEN 64 AND 4096),
  embedding real[] NOT NULL,
  indexed_at timestamptz NOT NULL DEFAULT ops.server_now(),
  PRIMARY KEY (claim_id, model_id),
  CHECK (cardinality(embedding) = dimensions)
);
COMMENT ON TABLE analysis.passage_embeddings IS
  'Rebuildable Vertex embedding cache. Exact cosine scoring is used at demo scale; no vector ANN index is assumed.';

CREATE FUNCTION analysis.make_search_passage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, analysis, core, ref AS $$
DECLARE r core.records; e core.entities; v ref.variables; body text; kind text;
BEGIN
  SELECT * INTO r FROM core.records WHERE record_id=NEW.record_id;
  SELECT * INTO e FROM core.entities WHERE entity_id=NEW.entity_id;
  SELECT * INTO v FROM ref.variables WHERE variable_key=NEW.variable_key;
  body := nullif(btrim(NEW.qualifiers->>'passage'), '');
  kind := 'quoted_passage';
  IF body IS NULL THEN body := nullif(btrim(r.payload->>'text'), ''); kind := 'report_text'; END IF;
  IF body IS NULL THEN body := nullif(btrim(r.payload->>'note'), ''); kind := 'report_note'; END IF;
  IF body IS NULL THEN
    body := concat_ws(' ', e.name, v.display_name, coalesce(NEW.value_text, NEW.value_num::text), NEW.unit_key);
    kind := 'structured_summary';
  END IF;
  INSERT INTO analysis.search_passages(claim_id,passage,passage_kind,language_code)
    VALUES(NEW.claim_id,left(body,4000),kind,coalesce(nullif(r.payload->>'language',''),'und'))
    ON CONFLICT (claim_id) DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION analysis.make_search_passage() FROM PUBLIC;
CREATE TRIGGER trg_search_passage AFTER INSERT ON analysis.claims
  FOR EACH ROW EXECUTE FUNCTION analysis.make_search_passage();

-- Existing evidence becomes searchable without rewriting any immutable record.
INSERT INTO analysis.search_passages(claim_id,passage,passage_kind,language_code)
SELECT c.claim_id,
  left(coalesce(nullif(btrim(c.qualifiers->>'passage'),''),nullif(btrim(r.payload->>'text'),''),
    nullif(btrim(r.payload->>'note'),''),concat_ws(' ',e.name,v.display_name,coalesce(c.value_text,c.value_num::text),c.unit_key)),4000),
  CASE WHEN nullif(btrim(c.qualifiers->>'passage'),'') IS NOT NULL THEN 'quoted_passage'
       WHEN nullif(btrim(r.payload->>'text'),'') IS NOT NULL THEN 'report_text'
       WHEN nullif(btrim(r.payload->>'note'),'') IS NOT NULL THEN 'report_note'
       ELSE 'structured_summary' END,
  coalesce(nullif(r.payload->>'language',''),'und')
FROM analysis.claims c JOIN core.records r USING(record_id)
JOIN core.entities e ON e.entity_id=c.entity_id JOIN ref.variables v USING(variable_key)
WHERE c.claim_kind='observation'
ON CONFLICT (claim_id) DO NOTHING;

CREATE FUNCTION analysis.cosine_similarity(a real[], b real[]) RETURNS double precision
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN cardinality(a)<>cardinality(b) THEN NULL
              ELSE sum(x::double precision*y::double precision) /
                   nullif(sqrt(sum(x::double precision*x::double precision)*sum(y::double precision*y::double precision)),0) END
  FROM unnest(a,b) AS t(x,y)
$$;

GRANT SELECT ON analysis.search_passages, analysis.passage_embeddings TO ft_api,ft_analyst,ft_collector,ft_engine;
-- The collector indexes derived text; neither role can change the underlying claim.
GRANT INSERT,UPDATE ON analysis.passage_embeddings TO ft_collector,ft_engine;
GRANT EXECUTE ON FUNCTION analysis.cosine_similarity(real[],real[]) TO ft_api,ft_analyst,ft_engine;

-- Owner-only labels. No app role gets USAGE on sim, so search cannot read its answers.
CREATE TABLE sim.search_query_labels (
  incident_key text NOT NULL,
  query_key text NOT NULL,
  query_text text NOT NULL,
  expected_record_keys text[] NOT NULL,
  PRIMARY KEY(incident_key,query_key)
);
CREATE TABLE sim.search_pair_labels (
  incident_key text NOT NULL,
  record_a_key text NOT NULL,
  record_b_key text NOT NULL,
  expected_relation text NOT NULL CHECK (expected_relation IN
    ('close_copy','paraphrase_copy','translation_copy','independent_conflict','state_change','different_scope')),
  PRIMARY KEY(incident_key,record_a_key,record_b_key)
);
