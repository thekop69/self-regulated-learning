-- Classes: one per teacher group. The teacher key is stored only as a hash.
CREATE TABLE classes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  teacher_key_hash TEXT NOT NULL,
  research_enabled INTEGER NOT NULL DEFAULT 0,
  consent_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Tasks: a question in any subject, with success criteria the student self-assesses against.
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id),
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  question TEXT NOT NULL,
  criteria TEXT NOT NULL,          -- JSON array of strings
  source_text TEXT,
  moves TEXT NOT NULL,             -- JSON array of move keys the teacher allows
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_tasks_class ON tasks(class_id);

-- Students: nickname + PIN within a class. anon_code is what research exports use.
CREATE TABLE students (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id),
  nickname TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  token_hash TEXT,
  anon_code TEXT NOT NULL,
  consent INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  level_locked INTEGER NOT NULL DEFAULT 0,  -- teacher pinned the level
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(class_id, nickname)
);
CREATE INDEX idx_students_token ON students(token_hash);

-- Cycles: one full Zimmerman cycle (forethought -> performance -> self-reflection).
CREATE TABLE cycles (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  task_id TEXT NOT NULL REFERENCES tasks(id),
  status TEXT NOT NULL DEFAULT 'forethought', -- forethought | performance | final | reflection | done
  level INTEGER NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  performance_started_at TEXT,
  reflection_started_at TEXT,
  completed_at TEXT,
  -- forethought
  prev_strategy TEXT,              -- the "next time" plan carried in from the last cycle
  restated_task TEXT,
  goal TEXT,
  goal_type TEXT,
  planned_moves TEXT,              -- JSON array of move keys in the student's chosen order
  strategy_plan TEXT,              -- how the student will use last time's plan
  confidence_pre INTEGER,
  interest_pre INTEGER,
  predicted_criteria INTEGER,
  -- performance
  current_move TEXT,               -- 'initial', a move key, 'choose' (level 4) or 'final'
  done_moves TEXT NOT NULL DEFAULT '[]',
  skipped_moves TEXT NOT NULL DEFAULT '[]',  -- moves the student chose to move on from unfinished
  -- self-reflection
  final_answer TEXT,
  self_assessment TEXT,            -- JSON [{criterion, rating, evidence}]
  confidence_post INTEGER,
  ai_assessment TEXT,              -- JSON {criteria:[{criterion, evidence_seen, note}], weakest_link, what_changed}
  attribution TEXT,
  attribution_note TEXT,
  satisfaction INTEGER,
  next_strategy TEXT
);
CREATE INDEX idx_cycles_student ON cycles(student_id);
CREATE INDEX idx_cycles_task ON cycles(task_id);

-- Every message in the performance dialogue.
CREATE TABLE turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id TEXT NOT NULL REFERENCES cycles(id),
  role TEXT NOT NULL,              -- student | coach | card
  move TEXT,
  content TEXT NOT NULL,
  meta TEXT,                       -- JSON: move_satisfied, teacher_note, etc.
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_turns_cycle ON turns(cycle_id);

-- The argument map: the student's own sentence for each move.
CREATE TABLE map_entries (
  cycle_id TEXT NOT NULL REFERENCES cycles(id),
  slot TEXT NOT NULL,              -- 'initial', a move key, or 'final'
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (cycle_id, slot)
);

-- Monitoring check-ins (Pintrich: cognition, motivation/affect, behaviour).
CREATE TABLE checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id TEXT NOT NULL REFERENCES cycles(id),
  after_turn INTEGER NOT NULL,
  on_track INTEGER NOT NULL,       -- 1..3 (no, partly, yes)
  effort INTEGER NOT NULL,         -- 1..5
  feeling TEXT NOT NULL,           -- confident | curious | ok | confused | frustrated | bored
  need_help INTEGER NOT NULL,      -- 0/1
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_checkins_cycle ON checkins(cycle_id);

-- Help-seeking: each rung of the hint ladder the student chose to climb.
CREATE TABLE hints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id TEXT NOT NULL REFERENCES cycles(id),
  move TEXT NOT NULL,
  rung INTEGER NOT NULL,           -- 1 nudge, 2 analogous example, 3 worked example
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_hints_cycle ON hints(cycle_id);
