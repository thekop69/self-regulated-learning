-- Simulations run in parts, each its own Workflow instance, because Cloudflare's free
-- plan allows only 50 outgoing calls per instance. Every finished step is saved here,
-- so the next part replays them without calling anything and carries on.
CREATE TABLE sim_steps (
  run_id TEXT NOT NULL REFERENCES sim_runs(id),
  name TEXT NOT NULL,
  result TEXT NOT NULL,                    -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (run_id, name)
);

ALTER TABLE sim_runs ADD COLUMN part INTEGER NOT NULL DEFAULT 1;
