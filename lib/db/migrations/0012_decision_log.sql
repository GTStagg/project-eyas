-- 0012: a lasting record of answers to approval requests, and the switch for
-- the daily posture record.
-- Statements are separated by a single '-->' marker on its own line.
-- Forward-only: NEVER edit this file once shipped. Add a new 000N_<name>.sql.
--
-- Conversations are cleared after 72 hours, so what was approved in one has to
-- be kept apart. Each request gets an 'answer' row when it's answered and, if
-- it ran, a 'result' row when the call returns. An answer of 'allow' with no
-- result means Eyas stopped in between. Append-only, and read per tenant.

CREATE TABLE IF NOT EXISTS chat_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  env_id TEXT NOT NULL,
  session_id TEXT,
  tool_use_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  tool TEXT NOT NULL,
  detail_json TEXT NOT NULL
);

-->

CREATE INDEX IF NOT EXISTS chat_approvals_env_at_idx
  ON chat_approvals(env_id, at DESC);

-->

CREATE TRIGGER IF NOT EXISTS chat_approvals_no_update
BEFORE UPDATE ON chat_approvals
BEGIN
  SELECT RAISE(FAIL, 'chat_approvals is append-only');
END;

-->

CREATE TRIGGER IF NOT EXISTS chat_approvals_no_delete
BEFORE DELETE ON chat_approvals
BEGIN
  SELECT RAISE(FAIL, 'chat_approvals is append-only');
END;

-->

-- NULL or 'on' records once a day. 'off' stops it.
ALTER TABLE settings ADD COLUMN daily_record TEXT;
