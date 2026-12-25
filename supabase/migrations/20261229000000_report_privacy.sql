-- A sender can take back photos, and old ones can be removed. Reports, their history and the audit log still cannot be deleted by the API.
GRANT DELETE ON report_attachments TO service_role;
CREATE INDEX report_attachments_day_idx ON report_attachments (created_at) INCLUDE (bytes);   -- the daily limit on photo storage
