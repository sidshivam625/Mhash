-- Local fictional workspace only; the fixture runner refuses live databases.
INSERT INTO ops.actors(actor_key,kind,role_key,display_name) VALUES
 ('workspace-public','service','reporter','Community submission'),
 ('workspace-responder','human','responder','Local responder'),
 ('workspace-analyst','human','reviewer','Local analyst / reviewer')
ON CONFLICT (actor_key) DO NOTHING;
INSERT INTO core.datasets(dataset_key,title,publisher_org_id,data_mode,update_mode,requires_review,timestamp_semantics)
SELECT 'workspace-' || channel, title, org_id, 'synthetic','manual',true,
 'Explicit observation timestamp; actual server receipt; fictional workspace only'
FROM core.organizations CROSS JOIN (VALUES
 ('public','Community observations'),('responder','Responder field observations'),('import','Analyst imports')
) x(channel,title) WHERE org_key='demo-field-observers'
ON CONFLICT (dataset_key) DO NOTHING;
INSERT INTO workspace.incident_channels(incident_id,channel,dataset_id)
SELECT i.incident_id,x.channel,d.dataset_id FROM core.incidents i
CROSS JOIN (VALUES ('public'),('responder'),('import')) x(channel)
JOIN core.datasets d ON d.dataset_key='workspace-' || x.channel
WHERE i.incident_key='demo-flood-01' ON CONFLICT DO NOTHING;
INSERT INTO analysis.freshness_rules(variable_key,entity_type,max_age_seconds,threshold_basis,rule_version,notes)
SELECT variable_key,entity_type,age,'product_rule','workspace-demo-v1','Illustrative demo threshold, not calibrated'
FROM (VALUES ('accessibility','road',1200),('capacity_remaining','shelter',600),
 ('operational_status','shelter',1200),('river_trend','station',900)) x(variable_key,entity_type,age)
WHERE NOT EXISTS (SELECT 1 FROM analysis.freshness_rules WHERE rule_version='workspace-demo-v1');
INSERT INTO analysis.coverage_inventories(inventory_key,incident_id,layer,description)
SELECT 'workspace-demo-coverage',incident_id,'operational','Explicit fictional assets and properties tracked by the workspace'
FROM core.incidents WHERE incident_key='demo-flood-01' ON CONFLICT DO NOTHING;
INSERT INTO analysis.inventory_members(inventory_id,entity_id,variable_key)
SELECT inventory_id,entity_id,variable_key FROM analysis.coverage_inventories
CROSS JOIN (VALUES ('road-r12','accessibility'),('shelter-a','capacity_remaining'),
 ('shelter-a','operational_status'),('river-gauge-1','river_trend')) x(entity_key,variable_key)
JOIN core.entities USING(entity_key) WHERE inventory_key='workspace-demo-coverage' ON CONFLICT DO NOTHING;
