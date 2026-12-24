-- Phase 2B: the data.gov.in connector and incomplete-retrieval detection add error classes. Widening only; no data changes.
ALTER TABLE ingestion_runs DROP CONSTRAINT ingestion_runs_error_class_check;
ALTER TABLE ingestion_runs ADD CONSTRAINT ingestion_runs_error_class_check CHECK (error_class IS NULL OR error_class IN
  ('disabled','missing_credentials','host_not_allowed','tls_failure','timeout','http_error','rate_limited','too_large','bad_content_type','redirect_refused','parse_error','schema_error','network_error','internal',
   'auth_failed','bad_resource_url','incomplete_retrieval'));
