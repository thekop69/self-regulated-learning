-- Classroom simulations: a teacher agent and student persona agents using the app,
-- shown live on the public /simulation page.
CREATE TABLE sim_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'queued',   -- queued | running | done | failed
  options TEXT NOT NULL,                   -- JSON SimOptions
  class_code TEXT,
  summary TEXT,                            -- JSON: tasks, per-student indicators, review
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX sim_runs_created ON sim_runs(created_at);

CREATE TABLE sim_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES sim_runs(id),
  key TEXT NOT NULL,                       -- stable per action, so a retried step never shows twice
  actor TEXT NOT NULL,                     -- teacher | system | a student nickname
  kind TEXT NOT NULL,
  data TEXT NOT NULL,                      -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, key)
);
CREATE INDEX sim_events_run ON sim_events(run_id, id);
