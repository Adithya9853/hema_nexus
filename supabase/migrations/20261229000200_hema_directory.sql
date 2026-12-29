-- Private Hema Nexus owner lists. This schema must stay outside the Data API.
CREATE SCHEMA hema_nexus;
REVOKE ALL ON SCHEMA hema_nexus FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE hema_nexus.snapshots (
  workspace_id bigint PRIMARY KEY,
  version bigint NOT NULL,
  payload jsonb,
  synced_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hema_nexus.snapshots ENABLE ROW LEVEL SECURITY;

-- Only this write-only RPC is reachable by a server-side key. A later
-- version wins even when a failed request is delivered out of order.
CREATE FUNCTION public.hn_sync_directory(changes jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  applied integer;
BEGIN
  IF jsonb_typeof(changes) IS DISTINCT FROM 'array' OR jsonb_array_length(changes)>50 THEN
    RAISE EXCEPTION 'Expected a directory batch of at most 50 entries';
  END IF;
  INSERT INTO hema_nexus.snapshots AS previous(workspace_id,version,payload)
    SELECT x.workspace_id,x.version,x.snapshot
    FROM jsonb_to_recordset(changes) AS x(workspace_id bigint,version bigint,snapshot jsonb)
  ON CONFLICT(workspace_id) DO UPDATE
    SET version=excluded.version,payload=excluded.payload,synced_at=now()
    WHERE excluded.version>previous.version;
  GET DIAGNOSTICS applied=ROW_COUNT;
  RETURN applied;
END;
$$;
REVOKE ALL ON FUNCTION public.hn_sync_directory(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hn_sync_directory(jsonb) TO service_role;

CREATE VIEW hema_nexus.people WITH (security_invoker=true) AS
SELECT workspace_id, payload->>'patient_id' AS patient_id,
  payload->>'display_name' AS display_name,
  (payload->>'created_at')::timestamptz AS created_at,
  (payload->>'updated_at')::timestamptz AS updated_at,
  jsonb_array_length(payload->'reports') AS non_sample_reports,
  jsonb_array_length(payload->'visits') AS visits_in_queue, synced_at
FROM hema_nexus.snapshots WHERE payload IS NOT NULL;

CREATE VIEW hema_nexus.visits WITH (security_invoker=true) AS
SELECT s.workspace_id AS queue_workspace, v.visit_id, v.patient_id, v.name AS patient_name,
  CASE WHEN v.visit_id LIKE 'W-%' THEN 'Walk-in' ELSE 'QR' END AS check_in,
  CASE v.facility WHEN 1 THEN 'Hospital' WHEN 2 THEN 'Diagnostic centre' END AS facility,
  v.status, v.tests, v.opened_at
FROM hema_nexus.snapshots s CROSS JOIN LATERAL jsonb_to_recordset(s.payload->'visits')
  AS v(visit_id text,patient_id text,name text,facility int,status text,tests jsonb,opened_at timestamptz);

CREATE VIEW hema_nexus.walk_ins WITH (security_invoker=true) AS
SELECT * FROM hema_nexus.visits WHERE check_in='Walk-in';

CREATE VIEW hema_nexus.reports WITH (security_invoker=true) AS
SELECT s.workspace_id, r.report_id, r.patient_id, r.name AS patient_name,
  CASE r.facility WHEN 0 THEN 'Patient' WHEN 1 THEN 'Hospital' WHEN 2 THEN 'Diagnostic centre' END AS facility,
  r.source, r.panel, r.recorded_at, r.readings
FROM hema_nexus.snapshots s CROSS JOIN LATERAL jsonb_to_recordset(s.payload->'reports')
  AS r(report_id text,patient_id text,name text,facility int,source text,panel text,recorded_at timestamptz,readings jsonb);

-- Count a published facility report only once. Keep its received copy if
-- the originating workspace has since closed.
CREATE VIEW hema_nexus.results WITH (security_invoker=true) AS
SELECT r.workspace_id, r.report_id, coalesce(r.patient_id,
         (SELECT copy.patient_id FROM hema_nexus.reports copy WHERE copy.report_id=r.report_id AND copy.source='received' LIMIT 1)) AS patient_id, r.patient_name, r.facility, r.source, r.panel,
       r.recorded_at, m.measurement, m.result, m.unit
FROM hema_nexus.reports r CROSS JOIN LATERAL jsonb_to_recordset(r.readings)
  AS m(measurement text,result text,unit text)
WHERE r.source<>'received' OR NOT EXISTS
  (SELECT 1 FROM hema_nexus.reports original
    WHERE original.report_id=r.report_id AND original.source='facility');

CREATE VIEW hema_nexus.activity WITH (security_invoker=true) AS
SELECT s.workspace_id, s.payload->>'patient_id' AS workspace_patient_id,
  a.logged_at, a.event,
  CASE a.facility WHEN 0 THEN 'Patient' WHEN 1 THEN 'Hospital' WHEN 2 THEN 'Diagnostic centre' END AS workspace_type
FROM hema_nexus.snapshots s CROSS JOIN LATERAL jsonb_to_recordset(s.payload->'activity')
  AS a(logged_at timestamptz,event text,facility int);

REVOKE ALL ON ALL TABLES IN SCHEMA hema_nexus FROM PUBLIC, anon, authenticated, service_role;
