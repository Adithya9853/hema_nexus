-- One pending change per workspace. The delivery worker sees only committed data.
CREATE SEQUENCE hn_directory_version;
CREATE TABLE hn_directory_queue (
  workspace_id bigint PRIMARY KEY,
  version bigint NOT NULL DEFAULT nextval('hn_directory_version'),
  queued_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON hn_directory_queue FROM PUBLIC;
REVOKE ALL ON SEQUENCE hn_directory_version FROM PUBLIC;
CREATE FUNCTION hn_queue_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hn_directory_queue(workspace_id)
  VALUES (CASE WHEN TG_OP='DELETE' THEN OLD.id ELSE NEW.id END)
  ON CONFLICT(workspace_id) DO UPDATE SET version=excluded.version, queued_at=now();
  RETURN NULL;
END;
$$;
CREATE TRIGGER hn_directory_change AFTER INSERT OR UPDATE OR DELETE ON hn_workspaces
FOR EACH ROW EXECUTE FUNCTION hn_queue_update();
INSERT INTO hn_directory_queue(workspace_id) SELECT id FROM hn_workspaces
ON CONFLICT DO NOTHING;

-- Keep historical QR matches only where the source carries an ID or a
-- linked report. Names are not unique and cannot identify a patient.
CREATE VIEW hn_visit_directory AS
SELECT v.workspace_id, v.visit_id, v.patient_name, v.facility, v.status, v.opened_at,
  CASE WHEN v.visit_id LIKE 'W-%' THEN NULL
       WHEN v.data->>'patientId' IS NOT NULL THEN v.data->>'patientId'
       WHEN NOT ((w.state->'outbound') ? v.visit_id) THEN w.state->>'patientId'
       ELSE (SELECT p.patient_id FROM hn_profiles p JOIN hn_reports r ON p.workspace_id=r.workspace_id
             WHERE r.source='received' AND r.report_id=v.visit_id LIMIT 1) END AS patient_id,
  v.data->'tests' AS tests
FROM hn_visits v JOIN hn_workspaces w ON v.workspace_id=w.id;
REVOKE ALL ON hn_visit_directory FROM PUBLIC;

-- Explicit allowlist. No session keys, QR material, pending links or photos.
CREATE VIEW hn_directory_payload AS
SELECT q.workspace_id, q.version, q.queued_at,
  CASE WHEN w.id IS NULL THEN NULL ELSE jsonb_build_object(
    'patient_id',w.state->>'patientId','display_name',w.state->>'name',
    'created_at',w.created_at,'updated_at',w.updated_at,
    'visits',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'visit_id',v.visit_id,'patient_id',v.patient_id,'name',v.patient_name,'facility',v.facility,
      'opened_at',v.opened_at,'status',v.status,
      'tests',(SELECT coalesce(jsonb_agg(t.measurement ORDER BY t.test_id),'[]')
        FROM hn_tests t WHERE v.tests @> jsonb_build_array(t.test_id))
    )) FROM hn_visit_directory v WHERE v.workspace_id=w.id),'[]'),
    'reports',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'report_id',r.report_id,'patient_id',CASE WHEN r.source='facility'
        THEN (SELECT v.patient_id FROM hn_visit_directory v WHERE v.workspace_id=w.id AND v.visit_id=r.report_id)
        ELSE w.state->>'patientId' END,'name',r.patient_name,'facility',r.facility,
      'source',r.source,'panel',r.panel,'recorded_at',r.recorded_at,
      'readings',(SELECT jsonb_agg(jsonb_build_object(
          'measurement',t.measurement,'result',m.value,'unit',t.unit) ORDER BY t.test_id)
        FROM jsonb_each_text(r.data->'values') m JOIN hn_tests t ON t.test_id=m.key::int)
    )) FROM hn_reports r WHERE r.workspace_id=w.id AND r.source<>'sample'),'[]'),
    'activity',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'event',a.event,'facility',a.facility,'logged_at',a.logged_at) ORDER BY a.logged_at DESC)
      FROM hn_activity a WHERE a.workspace_id=w.id),'[]')
  ) END AS snapshot
FROM hn_directory_queue q LEFT JOIN hn_workspaces w ON q.workspace_id=w.id;
REVOKE ALL ON hn_directory_payload FROM PUBLIC;
