export interface Task {
  id: string;
  title: string;
  subject: string;
  question: string;
  criteria: string[];
  source_text: string | null;
  moves: string[];
  active: boolean;
  created_at: string;
}

export interface TurnView {
  id: number;
  role: "student" | "coach" | "card";
  move: string | null;
  content: string;
  meta: {
    kind?: string;
    move_satisfied?: boolean;
    teacher_note?: string;
    example?: { claim: string; answer: string };
    why?: string;
    options?: string[];
    rung?: number;
  };
  created_at: string;
}

export interface SelfAssessmentItem {
  criterion: string;
  rating: "met" | "partly" | "not_yet";
  evidence: string;
}

export interface AiAssessment {
  criteria: { criterion: string; evidence_seen: "clear" | "partial" | "not_yet"; note: string }[];
  weakest_link: string;
  what_changed: string;
}

export interface Measures {
  criteria_count: number | null;
  self_met: number | null;
  ai_clear: number | null;
  calibration_pred_self: number | null;
  calibration_self_ai: number | null;
  confidence_change: number | null;
  attribution_controllable: number | null;
}

export interface Cycle extends Measures {
  id: string;
  task_id: string;
  status: "forethought" | "performance" | "reflection" | "done";
  level: number;
  started_at: string;
  completed_at: string | null;
  prev_strategy: string | null;
  restated_task: string | null;
  goal: string | null;
  goal_type: string | null;
  planned_moves: string[];
  strategy_plan: string | null;
  confidence_pre: number | null;
  interest_pre: number | null;
  predicted_criteria: number | null;
  current_move: string | null;
  done_moves: string[];
  skipped_moves: string[];
  final_answer: string | null;
  self_assessment: SelfAssessmentItem[] | null;
  confidence_post: number | null;
  ai_assessment: AiAssessment | null;
  attribution: string | null;
  attribution_note: string | null;
  satisfaction: number | null;
  next_strategy: string | null;
}

export interface CycleCheckin {
  id: number;
  after_turn: number;
  on_track: number;
  effort: number;
  feeling: string;
  need_help: number;
  created_at: string;
}

export interface FullCycle {
  cycle: Cycle;
  task: Task;
  turns: TurnView[];
  map: Record<string, string>;
  hints: { move: string; rung: number; content: string; created_at: string }[];
  checkins: CycleCheckin[];
  student?: { nickname: string; anon_code: string; level: number };
  level_change?: { from: number; to: number } | null;
}
