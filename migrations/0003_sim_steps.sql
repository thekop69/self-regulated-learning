-- A simulation now runs as a chain of short Workflow instances, so no single instance
-- goes past the Workers Free plan's limit of 50 outgoing requests. Each finished step's
-- output is kept here, and the next instance in the chain replays from it.
CREATE TABLE sim_steps (
  run_id TEXT NOT NULL REFERENCES sim_runs(id),
  name TEXT NOT NULL,
  output TEXT NOT NULL,                    -- JSON {"v": <step output>}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (run_id, name)
);

-- The Workflow instance currently running the simulation (null = the run id itself).
ALTER TABLE sim_runs ADD COLUMN instance_id TEXT;
