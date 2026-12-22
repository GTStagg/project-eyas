-- 0010: durable investigations.
-- Statements are separated by a single '-->' marker on its own line.
-- Forward-only: NEVER edit this file once shipped. Add a new 000N_<name>.sql.
--
-- One investigation covers one host or identity and the open detections it had
-- when the run started. Everything belongs to a tenant (env_id), and every read
-- filters on it. Evidence and events are append-only, like ir_run_turns: they
-- are the record of what the tools returned and what the operator approved.

CREATE TABLE IF NOT EXISTS investigations (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  phase TEXT NOT NULL,
  subject_json TEXT NOT NULL,
  host_json TEXT,
  report_json TEXT,
  error TEXT,
  decision TEXT,
  decision_note TEXT,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-->

CREATE INDEX IF NOT EXISTS investigations_env_subject_idx
  ON investigations(env_id, subject_key, created_at DESC);

-->

CREATE TABLE IF NOT EXISTS investigation_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  ref TEXT NOT NULL,
  tool TEXT NOT NULL,
  input_json TEXT NOT NULL,
  output TEXT NOT NULL,
  is_error INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE (investigation_id, ref)
);

-->

CREATE TABLE IF NOT EXISTS investigation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  detail_json TEXT NOT NULL
);

-->

CREATE INDEX IF NOT EXISTS investigation_events_inv_idx
  ON investigation_events(investigation_id, id);

-->

CREATE TABLE IF NOT EXISTS investigation_plans (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  hash TEXT NOT NULL,
  status TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  approved_step_ids_json TEXT,
  results_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  approved_at INTEGER
);

-->

CREATE INDEX IF NOT EXISTS investigation_plans_inv_idx
  ON investigation_plans(investigation_id, created_at DESC);

-->

CREATE TABLE IF NOT EXISTS investigation_fingerprints (
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  env_id TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (env_id, value, investigation_id)
);

-->

CREATE TRIGGER IF NOT EXISTS investigation_evidence_no_update
BEFORE UPDATE ON investigation_evidence
BEGIN
  SELECT RAISE(FAIL, 'investigation_evidence is append-only');
END;

-->

CREATE TRIGGER IF NOT EXISTS investigation_evidence_no_delete
BEFORE DELETE ON investigation_evidence
BEGIN
  SELECT RAISE(FAIL, 'investigation_evidence is append-only');
END;

-->

CREATE TRIGGER IF NOT EXISTS investigation_events_no_update
BEFORE UPDATE ON investigation_events
BEGIN
  SELECT RAISE(FAIL, 'investigation_events is append-only');
END;

-->

CREATE TRIGGER IF NOT EXISTS investigation_events_no_delete
BEFORE DELETE ON investigation_events
BEGIN
  SELECT RAISE(FAIL, 'investigation_events is append-only');
END;
