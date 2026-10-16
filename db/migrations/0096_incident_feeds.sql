-- module: incident_feeds
-- requires: workspace
-- Explicitly attach a configured collector feed to the incident it serves.
CREATE TABLE workspace.incident_feeds (
  incident_id bigint NOT NULL REFERENCES core.incidents,
  dataset_id bigint NOT NULL REFERENCES core.datasets,
  PRIMARY KEY (incident_id,dataset_id)
);
GRANT SELECT ON workspace.incident_feeds TO ft_collector,ft_api,ft_analyst,ft_admin;
GRANT INSERT,DELETE ON workspace.incident_feeds TO ft_admin;
