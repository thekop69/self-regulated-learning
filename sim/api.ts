// Minimal client for the Think It Through API (see the app's docs/API.md).
// The simulated agents only ever touch the app through these HTTP calls,
// exactly as a real teacher's browser or student's browser would.

export type MoveKey = "clarify" | "assumptions" | "evidence" | "perspectives" | "implications" | "refine" | "meta";
export const MOVE_KEYS: MoveKey[] = ["clarify", "assumptions", "evidence", "perspectives", "implications", "refine", "meta"];

export interface Task {
  id: string;
  title: string;
  subject: string;
  question: string;
  criteria: string[];
  source_text: string | null;
  moves: MoveKey[];
}

export interface TurnView {
  id: number;
  role: "student" | "coach" | "card";
  move: string | null;
  content: string;
  meta: { kind?: string; move_satisfied?: boolean; teacher_note?: string; example?: { claim: string; answer: string }; why?: string; options?: string[]; rung?: number };
}

export interface FullCycle {
  cycle: {
    id: string;
    status: "forethought" | "performance" | "reflection" | "done";
    level: number;
    current_move: string | null;
    planned_moves: MoveKey[];
    done_moves: string[];
    skipped_moves: string[];
    prev_strategy: string | null;
    goal: string | null;
    confidence_pre: number | null;
    confidence_post: number | null;
    predicted_criteria: number | null;
    self_met: number | null;
    ai_clear: number | null;
    calibration_pred_self: number | null;
    calibration_self_ai: number | null;
    ai_assessment: { criteria: { criterion: string; evidence_seen: string; note: string }[]; weakest_link: string; what_changed: string } | null;
    [k: string]: unknown;
  };
  task: Task;
  turns: TurnView[];
  map: Record<string, string>;
  hints: { move: string; rung: number; content: string }[];
  checkins: unknown[];
  level_change?: unknown;
  student?: unknown;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(base: string, method: string, path: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const res = await fetch(new URL(path, base), {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).error ?? text;
    } catch {}
    throw new ApiError(res.status, `${method} ${path} -> ${res.status}: ${msg}`);
  }
  const type = res.headers.get("content-type") ?? "";
  return (type.includes("json") ? JSON.parse(text) : text) as T;
}

export class TeacherApi {
  constructor(public base: string, public code: string, private key: string) {}

  static async createClass(base: string, name: string, adminCode?: string) {
    const r = await call<{ code: string; teacher_key: string }>(base, "POST", "/api/classes", { name, admin_code: adminCode }, {});
    return new TeacherApi(base, r.code, r.teacher_key);
  }

  get teacherKey() {
    return this.key;
  }

  private req<T>(method: string, path: string, body?: unknown) {
    return call<T>(this.base, method, path, body, { authorization: `Bearer ${this.key}`, "x-class-code": this.code });
  }

  classView() {
    return this.req<{ klass: unknown; tasks: Task[]; students: { id: string; nickname: string; level: number; [k: string]: unknown }[]; cycles: any[] }>("GET", "/api/teacher/class");
  }
  setResearch(on: boolean) {
    return this.req("PATCH", "/api/teacher/class", { research_enabled: on });
  }
  createTask(t: { title: string; subject: string; question: string; criteria: string[]; source_text?: string; moves: MoveKey[] }) {
    return this.req<{ id: string }>("POST", "/api/teacher/tasks", t);
  }
  setStudentLevel(id: string, level: number) {
    return this.req("PATCH", `/api/teacher/students/${id}`, { level });
  }
  cycle(id: string) {
    return this.req<FullCycle>("GET", `/api/teacher/cycles/${id}`);
  }
  exportCsv(kind: "cycles" | "events") {
    return this.req<string>("GET", `/api/teacher/export/${kind}.csv`);
  }
}

export class StudentApi {
  private token = "";
  constructor(public base: string, public code: string, public nickname: string, private pin = "1234") {}

  async join() {
    const r = await call<{ token: string }>(this.base, "POST", "/api/student/join", { code: this.code, nickname: this.nickname, pin: this.pin, consent: true }, {});
    this.token = r.token;
  }

  private req<T>(method: string, path: string, body?: unknown) {
    return call<T>(this.base, method, path, body, { authorization: `Bearer ${this.token}` });
  }

  me() {
    return this.req<{ student: { nickname: string; level: number }; tasks: Task[]; cycles: unknown[]; last_strategy: string | null }>("GET", "/api/student/me");
  }
  startCycle(taskId: string) {
    return this.req<{ id: string }>("POST", "/api/cycles", { task_id: taskId });
  }
  get(id: string) {
    return this.req<FullCycle>("GET", `/api/cycles/${id}`);
  }
  forethought(id: string, body: unknown) {
    return this.req("POST", `/api/cycles/${id}/forethought`, body);
  }
  respond(id: string, text: string) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/respond`, { text });
  }
  choose(id: string, move: string) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/choose`, { move });
  }
  hint(id: string) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/hint`, {});
  }
  skip(id: string) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/skip`, {});
  }
  checkin(id: string, body: unknown) {
    return this.req("POST", `/api/cycles/${id}/checkin`, body);
  }
  final(id: string, final_answer: string) {
    return this.req("POST", `/api/cycles/${id}/final`, { final_answer });
  }
  assess(id: string, body: unknown) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/assess`, body);
  }
  reflect(id: string, body: unknown) {
    return this.req<FullCycle>("POST", `/api/cycles/${id}/reflect`, body);
  }
}
