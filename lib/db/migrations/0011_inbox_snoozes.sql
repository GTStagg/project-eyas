-- 0011: "Remind me later" on Today.
-- Forward-only: NEVER edit this file once shipped. Add a new 000N_<name>.sql.
--
-- One row per host or person put off until a time. newest_at is the newest
-- detection at that moment: anything newer brings the row back early.

CREATE TABLE IF NOT EXISTS inbox_snoozes (
  env_id TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  until INTEGER NOT NULL,
  newest_at TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (env_id, subject_key)
);
