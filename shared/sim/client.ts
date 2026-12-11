// Client for the app's own API, used by the simulated teacher and students.
// The agents only touch the app through these calls, exactly as a browser would.
// `fetcher` lets the same code run over HTTP (command line) or in-process (the Worker).

export type MoveKey = "clarify" | "assumptions" | "evidence" | "perspectives" | "implications" | "refine" | "meta";
export const MOVE_KEYS: MoveKey[] = ["clarify", "assumptions", "evidence", "perspectives", "implications", "refine", "meta"];

export type Fetcher = (req: Request) => Promise<Response>;

export interface SimTask {
  id: string;
  title: string;
  subject: string;
  question: string;
  criteria: string[];
  source_text: string | null;
  moves: MoveKey[];
  created_at?: string;
  active?: boolean;
}

export interface SimTurn {
  id: number;
  role: "student" | "coach" | "card";
  move: string | null;
  content: string;
  meta: { kind?: string; move_satisfied?: boolean; teacher_note?: string; example?: { claim: string; answer: string }; why?: string; options?: string[]; rung?: number };
}

export interface SimCycle {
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
    goal_type: string | null;
    confidence_pre: number | null;
    confidence_post: number | null;
    predicted_criteria: number | null;
    self_met: number | null;
    ai_clear: number | null;
    calibration_pred_self: number | null;
    calibration_self_ai: number | null;
    self_assessment: { criterion: string; rating: string; evidence: string }[] | null;
    ai_assessment: { criteria: { criterion: string; evidence_seen: string; note: string }[]; weakest_link: string; what_changed: string } | null;
    attribution: string | null;
    attribution_note: string | null;
    satisfaction: number | null;
    next_strategy: string | null;
    [k: string]: unknown;
  };
  task: SimTask;
  turns: SimTurn[];
  map: Record<string, string>;
  hints: { move: string; rung: number; content: string }[];
  checkins: unknown[];
  level_change?: unknown;
}

export class SimApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(fetcher: Fetcher, base: string, method: string, path: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const res = await fetcher(
    new Request(new URL(path, base), {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const j = JSON.parse(text);
      msg = j.error ?? text;
      if (j.issues) msg += ` ${JSON.stringify(j.issues).slice(0, 300)}`;
    } catch {}
    throw new SimApiError(res.status, `${method} ${path} -> ${res.status}: ${msg}`);
  }
  const type = res.headers.get("content-type") ?? "";
  return (type.includes("json") ? JSON.parse(text) : text) as T;
}

export class TeacherClient {
  constructor(
    private fetcher: Fetcher,
    public base: string,
    public code: string,
    public key: string,
  ) {}

  static async createClass(fetcher: Fetcher, base: string, name: string, adminCode?: string) {
    const r = await call<{ code: string; teacher_key: string }>(fetcher, base, "POST", "/api/classes", { name, admin_code: adminCode }, {});
    return new TeacherClient(fetcher, base, r.code, r.teacher_key);
  }

  private req<T>(method: string, path: string, body?: unknown) {
    return call<T>(this.fetcher, this.base, method, path, body, { authorization: `Bearer ${this.key}`, "x-class-code": this.code });
  }

  classView() {
    return this.req<{ tasks: SimTask[]; students: { id: string; nickname: string; level: number }[]; cycles: unknown[] }>("GET", "/api/teacher/class");
  }
  createTask(t: { title: string; subject: string; question: string; criteria: string[]; source_text?: string; moves: MoveKey[] }) {
    return this.req<{ id: string }>("POST", "/api/teacher/tasks", t);
  }
  setStudentLevel(id: string, level: number) {
    return this.req("PATCH", `/api/teacher/students/${id}`, { level });
  }
  cycle(id: string) {
    return this.req<SimCycle>("GET", `/api/teacher/cycles/${id}`);
  }
  exportCsv(kind: "cycles" | "events") {
    return this.req<string>("GET", `/api/teacher/export/${kind}.csv`);
  }
}

export class StudentClient {
  private token = "";
  constructor(
    private fetcher: Fetcher,
    public base: string,
    public code: string,
    public nickname: string,
    private pin = "1234",
  ) {}

  private req<T>(method: string, path: string, body?: unknown) {
    return call<T>(this.fetcher, this.base, method, path, body, { authorization: `Bearer ${this.token}` });
  }

  /** Join (or rejoin, which issues a fresh token). */
  async join() {
    const r = await call<{ token: string }>(this.fetcher, this.base, "POST", "/api/student/join", { code: this.code, nickname: this.nickname, pin: this.pin, consent: true }, {});
    this.token = r.token;
  }
  setToken(t: string) {
    this.token = t;
  }
  getToken() {
    return this.token;
  }

  me() {
    return this.req<{ tasks: SimTask[]; last_strategy: string | null }>("GET", "/api/student/me");
  }
  startCycle(taskId: string) {
    return this.req<{ id: string }>("POST", "/api/cycles", { task_id: taskId });
  }
  get(id: string) {
    return this.req<SimCycle>("GET", `/api/cycles/${id}`);
  }
  forethought(id: string, body: unknown) {
    return this.req("POST", `/api/cycles/${id}/forethought`, body);
  }
  respond(id: string, text: string) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/respond`, { text });
  }
  choose(id: string, move: string) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/choose`, { move });
  }
  hint(id: string) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/hint`, {});
  }
  skip(id: string) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/skip`, {});
  }
  checkin(id: string, body: unknown) {
    return this.req("POST", `/api/cycles/${id}/checkin`, body);
  }
  final(id: string, final_answer: string) {
    return this.req("POST", `/api/cycles/${id}/final`, { final_answer });
  }
  assess(id: string, body: unknown) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/assess`, body);
  }
  reflect(id: string, body: unknown) {
    return this.req<SimCycle>("POST", `/api/cycles/${id}/reflect`, body);
  }
}

/** Fit model text to the app's field limits (the app rejects the whole request otherwise). */
export function fit(text: string | undefined | null, min: number, max: number, pad = "(no more to say)"): string {
  let t = (text ?? "").trim();
  if (t.length < min) t = (t ? `${t} ${pad}` : pad).padEnd(min, ".");
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}
