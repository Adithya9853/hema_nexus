-- Session keys are SHA-256 digests, never raw cookies. Keep the numeric ID in
-- analytics so that an export cannot be used as a workspace credential.
CREATE TABLE hn_workspaces (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_key text NOT NULL UNIQUE,
  state jsonb NOT NULL,
  revision integer GENERATED ALWAYS AS ((state->>'revision')::integer) STORED NOT NULL,
  qr_digest text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Prevent old sessions from being re-imported after sign-out.
CREATE TABLE hn_closed_sessions (
  session_key text PRIMARY KEY,
  closed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hn_visits (
  workspace_id bigint NOT NULL REFERENCES hn_workspaces(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  visit_id text GENERATED ALWAYS AS (data->>'id') STORED,
  facility smallint GENERATED ALWAYS AS ((data->>'org')::smallint) STORED NOT NULL CHECK (facility IN (1,2)),
  patient_name text GENERATED ALWAYS AS (data->>'who') STORED NOT NULL,
  status text GENERATED ALWAYS AS (data->>'status') STORED NOT NULL
    CHECK (status IN ('Waiting','Ordered','Review','Published','Rejected')),
  opened_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id,visit_id)
);

CREATE TABLE hn_reports (
  workspace_id bigint NOT NULL REFERENCES hn_workspaces(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  report_id text GENERATED ALWAYS AS (data->>'id') STORED,
  facility smallint GENERATED ALWAYS AS ((data->>'org')::smallint) STORED NOT NULL CHECK (facility BETWEEN 0 AND 2),
  patient_name text GENERATED ALWAYS AS (data->>'who') STORED NOT NULL,
  panel text GENERATED ALWAYS AS (data->>'name') STORED NOT NULL,
  recorded_at timestamptz NOT NULL,
  source text NOT NULL CHECK (source IN ('sample','self_test','facility','received')),
  PRIMARY KEY (workspace_id,report_id)
);
CREATE INDEX hn_reports_date ON hn_reports(recorded_at DESC);
CREATE INDEX hn_visit_queue ON hn_visits(facility,status,opened_at DESC);

CREATE VIEW hn_profiles AS
  SELECT id AS workspace_id, state->>'patientId' AS patient_id,
    state->>'name' AS display_name, created_at, updated_at
  FROM hn_workspaces;

CREATE VIEW hn_activity AS
  SELECT w.id AS workspace_id, to_timestamp((entry->>'at')::float8 / 1000) AS logged_at,
    (entry->>'org')::int AS facility, entry->>'title' AS event
  FROM hn_workspaces w CROSS JOIN LATERAL jsonb_array_elements(w.state->'logs') entry;

CREATE TABLE hn_tests (
  test_id integer PRIMARY KEY,
  measurement text NOT NULL UNIQUE,
  unit text NOT NULL
);
INSERT INTO hn_tests VALUES
  (0,'Heart rate','bpm'),(1,'Blood pressure','mmHg'),(2,'Blood oxygen','%'),
  (3,'Blood glucose','mg/dL'),(4,'Haemoglobin','g/dL'),(5,'Total cholesterol','mg/dL'),
  (6,'Triglycerides','mg/dL'),(7,'Uric acid','mg/dL'),(8,'CRP','mg/L'),
  (9,'Temperature','°C'),(10,'Creatinine','mg/dL'),(11,'Urea','mg/dL');

-- One row per result. Exclude fixtures and copies collected by the patient
-- when counting original reports across the project.
CREATE VIEW hn_measurements AS
  SELECT r.workspace_id, r.report_id, r.source, r.recorded_at, r.facility,
    r.patient_name, r.panel, t.measurement, m.value AS result, t.unit
  FROM hn_reports r CROSS JOIN LATERAL jsonb_each_text(r.data->'values') m
  JOIN hn_tests t ON t.test_id = m.key::integer;

CREATE VIEW hn_collected_results AS
  SELECT * FROM hn_measurements WHERE source IN ('self_test','facility');

REVOKE ALL ON hn_workspaces, hn_closed_sessions, hn_visits, hn_reports, hn_tests,
  hn_activity, hn_measurements, hn_profiles, hn_collected_results FROM PUBLIC;
