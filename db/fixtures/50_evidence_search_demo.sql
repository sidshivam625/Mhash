-- A small FICTIONAL evidence-search case inside the existing demo flood incident.
-- Source text and typed claims are visible evidence. Expected relationships are kept in sim.* (owner-only).
DO $$
DECLARE x record; rid bigint; oid bigint; d_id bigint; e_id bigint;
BEGIN
  IF (SELECT value FROM ops.meta WHERE key='db_profile')='live' THEN
    RAISE EXCEPTION 'Evidence demo may not be loaded into a live database';
  END IF;
  SELECT entity_id INTO e_id FROM core.entities WHERE entity_key='road-r12';
  IF e_id IS NULL THEN RAISE EXCEPTION 'Load 10_road_shelter_synthetic.sql first'; END IF;
  IF EXISTS (SELECT 1 FROM core.records WHERE logical_record_key='evidence-alert-original') THEN RETURN; END IF;
  INSERT INTO analysis.origins(origin_key,description,verified,verification_method,verified_by)
    VALUES('demo-bulletin-001','Fictional original transport bulletin',true,'prepared_demo_source',
      (SELECT actor_id FROM ops.actors WHERE actor_key='fixture-admin'))
    ON CONFLICT(origin_key) DO NOTHING;
  SELECT origin_id INTO oid FROM analysis.origins WHERE origin_key='demo-bulletin-001';

  FOR x IN SELECT * FROM (VALUES
    -- key, dataset, language, source text, excerpt, value, scope, observed from/to, received, declared origin, verified origin
    ('evidence-alert-original','demo-transport-inspections','en',
     'Transport bulletin 001: Road R12 eastbound bridge approach is closed to ordinary traffic due to floodwater. Inspection covered 10:30 to 10:38 IST.',
     'Road R12 eastbound bridge approach is closed to ordinary traffic due to floodwater.','blocked',
     'direction=eastbound;section=bridge approach','2026-10-14T05:00:00Z','2026-10-14T05:08:00Z','2026-10-14T05:10:00Z',NULL,true),
    ('evidence-alert-close-copy','demo-news-copies','en',
     'Transport bulletin 001: Road R12 eastbound bridge approach is closed to ordinary traffic due to floodwater.',
     'Road R12 eastbound bridge approach is closed to ordinary traffic due to floodwater.','blocked',
     'direction=eastbound;section=bridge approach','2026-10-14T05:00:00Z','2026-10-14T05:08:00Z','2026-10-14T05:14:00Z','demo-bulletin-001',false),
    ('evidence-alert-paraphrase','demo-news-copies','en',
     'The eastbound crossing on Road R12 cannot be used by regular drivers; water covers the bridge approach. This repeats bulletin 001.',
     'The eastbound crossing on Road R12 cannot be used by regular drivers; water covers the bridge approach.','blocked',
     'direction=eastbound;section=bridge approach','2026-10-14T05:00:00Z','2026-10-14T05:08:00Z','2026-10-14T05:16:00Z','demo-bulletin-001',false),
    ('evidence-alert-hindi','demo-news-copies','hi',
     'परिवहन बुलेटिन 001: बाढ़ के पानी के कारण रोड R12 का पूर्व दिशा वाला पुल मार्ग सामान्य यातायात के लिए बंद है।',
     'बाढ़ के पानी के कारण रोड R12 का पूर्व दिशा वाला पुल मार्ग सामान्य यातायात के लिए बंद है।','blocked',
     'direction=eastbound;section=bridge approach','2026-10-14T05:00:00Z','2026-10-14T05:08:00Z','2026-10-14T05:18:00Z','demo-bulletin-001',false),
    ('evidence-field-conflict','demo-field-reports','en',
     'Independent field observer at Road R12 reports that the eastbound bridge approach was open to cars at 10:34 IST. This conflicts with bulletin 001 and awaits review.',
     'The eastbound bridge approach was open to cars at 10:34 IST.','open',
     'direction=eastbound;section=bridge approach','2026-10-14T05:03:00Z','2026-10-14T05:06:00Z','2026-10-14T05:09:00Z',NULL,false),
    ('evidence-reopening','demo-transport-inspections','en',
     'Transport update 002: inspectors reopened Road R12 eastbound bridge approach for ordinary traffic at 11:05 IST after the water receded.',
     'Inspectors reopened Road R12 eastbound bridge approach for ordinary traffic at 11:05 IST.','open',
     'direction=eastbound;section=bridge approach','2026-10-14T05:35:00Z','2026-10-14T05:40:00Z','2026-10-14T05:42:00Z',NULL,false),
    ('evidence-westbound','demo-transport-inspections','en',
     'Transport note: the westbound bridge approach on Road R12 remained open at 10:34 IST. This is a different direction from bulletin 001.',
     'The westbound bridge approach on Road R12 remained open at 10:34 IST.','open',
     'direction=westbound;section=bridge approach','2026-10-14T05:03:00Z','2026-10-14T05:06:00Z','2026-10-14T05:11:00Z',NULL,false)
  ) AS v(record_key,dataset_key,lang,source_text,passage,claim_value,scope_key,obs_start,obs_end,received,declared,verified)
  LOOP
    SELECT dataset_id INTO d_id FROM core.datasets WHERE dataset_key=x.dataset_key;
    INSERT INTO core.records(dataset_id,entity_id,logical_record_key,version_key,record_kind,data_mode,
      observed_start,observed_end,observed_time_quality,scenario_received_at,payload,content_sha256,normalization_version)
    VALUES(d_id,e_id,x.record_key,'v1','document','synthetic',x.obs_start::timestamptz,x.obs_end::timestamptz,
      'interval',x.received::timestamptz,jsonb_build_object('text',x.source_text,'language',x.lang,'simulated',true),
      encode(sha256(convert_to(x.source_text,'UTF8')),'hex'),'prepared-evidence-demo-v1')
    RETURNING record_id INTO rid;
    INSERT INTO analysis.claims(record_id,entity_id,variable_key,claim_kind,scope_key,qualifiers,value_text,
      observed_start,observed_end,observed_time_quality,declared_origin_key,verified_origin_id)
    VALUES(rid,e_id,'accessibility','observation',x.scope_key,
      jsonb_build_object('passage',x.passage,'method','prepared_demo_extraction'),x.claim_value,
      x.obs_start::timestamptz,x.obs_end::timestamptz,'interval',x.declared,CASE WHEN x.verified THEN oid ELSE NULL END);
  END LOOP;
END $$;

-- Link the source items themselves to the incident, not only their place entity.
-- This is idempotent so a previously loaded dev fixture receives the missing links.
INSERT INTO core.record_incidents(record_id,incident_id,method)
SELECT r.record_id,i.incident_id,'prepared_demo_fixture'
FROM core.records r CROSS JOIN core.incidents i
WHERE i.incident_key='demo-flood-01' AND r.logical_record_key IN (
  'evidence-alert-original','evidence-alert-close-copy','evidence-alert-paraphrase',
  'evidence-alert-hindi','evidence-field-conflict','evidence-reopening','evidence-westbound')
ON CONFLICT DO NOTHING;

-- Evaluation labels cannot be selected by ft_api, ft_analyst, or ft_engine.
INSERT INTO sim.search_query_labels(incident_key,query_key,query_text,expected_record_keys) VALUES
 ('demo-flood-01','exact','Road R12 eastbound bridge approach closed',ARRAY['evidence-alert-original']),
 ('demo-flood-01','paraphrase','eastbound crossing shut because the water covered it',ARRAY['evidence-alert-original','evidence-alert-paraphrase']),
 ('demo-flood-01','typo','Rod R12 bridge aproach closd',ARRAY['evidence-alert-original']),
 ('demo-flood-01','translation','पूर्व दिशा वाला पुल मार्ग बंद',ARRAY['evidence-alert-original','evidence-alert-hindi']),
 ('demo-flood-01','unrelated','football tournament results',ARRAY[]::text[])
ON CONFLICT DO NOTHING;
INSERT INTO sim.search_pair_labels(incident_key,record_a_key,record_b_key,expected_relation) VALUES
 ('demo-flood-01','evidence-alert-original','evidence-alert-close-copy','close_copy'),
 ('demo-flood-01','evidence-alert-original','evidence-alert-paraphrase','paraphrase_copy'),
 ('demo-flood-01','evidence-alert-original','evidence-alert-hindi','translation_copy'),
 ('demo-flood-01','evidence-alert-original','evidence-field-conflict','independent_conflict'),
 ('demo-flood-01','evidence-alert-original','evidence-reopening','state_change'),
 ('demo-flood-01','evidence-alert-original','evidence-westbound','different_scope')
ON CONFLICT DO NOTHING;
