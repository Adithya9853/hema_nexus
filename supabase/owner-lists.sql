-- Run as the project owner in Supabase SQL Editor. Each query is read-only.
-- Use workspace_id for a guest session. Use patient_id for linked demo history.
SELECT * FROM hema_nexus.people ORDER BY updated_at DESC;
SELECT * FROM hema_nexus.visits ORDER BY opened_at DESC;
SELECT * FROM hema_nexus.walk_ins ORDER BY opened_at DESC;
SELECT * FROM hema_nexus.reports ORDER BY recorded_at DESC;
SELECT * FROM hema_nexus.results ORDER BY recorded_at DESC, report_id, measurement;
SELECT * FROM hema_nexus.activity ORDER BY logged_at DESC;
