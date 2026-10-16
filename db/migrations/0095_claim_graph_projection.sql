-- module: claim_graph_projection
-- requires: trust,evidence_search
-- Every committed claim becomes a graph node linked to its registered place.
-- This applies equally to pipeline files, field observations and imports.
CREATE FUNCTION analysis.ensure_claim_about(p_claim_id bigint, p_entity_id bigint, p_record_id bigint, p_variable_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, analysis, core, ops AS $$
DECLARE claim_node bigint; entity_node bigint;
BEGIN
  claim_node := analysis.node_of('claim', p_claim_id);
  entity_node := analysis.node_of('entity', p_entity_id);
  INSERT INTO analysis.relations(from_node_id,to_node_id,relation_type,method,evidence,quality_status)
    VALUES(claim_node,entity_node,'ABOUT','database:claim-entity-v1',
      jsonb_build_object('record_id',p_record_id,'variable_key',p_variable_key),'unreviewed')
    ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION analysis.project_claim_about() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, analysis, core, ops AS $$
BEGIN
  PERFORM analysis.ensure_claim_about(NEW.claim_id,NEW.entity_id,NEW.record_id,NEW.variable_key);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_claim_graph_about AFTER INSERT ON analysis.claims
  FOR EACH ROW EXECUTE FUNCTION analysis.project_claim_about();

-- Existing claims become discoverable by the assistant's focused graph. The
-- relationship's knowledge time is this migration, not a fabricated past date.
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT claim_id,entity_id,record_id,variable_key FROM analysis.claims ORDER BY claim_id LOOP
    PERFORM analysis.ensure_claim_about(item.claim_id,item.entity_id,item.record_id,item.variable_key);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION analysis.ensure_claim_about(bigint,bigint,bigint,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION analysis.project_claim_about() FROM PUBLIC;
