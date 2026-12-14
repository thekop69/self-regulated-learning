import { Hono, type Context } from "hono";
import { z } from "zod";
import { Coach, CoachError, MockCoach, type TaskContext, type Turn } from "./coach";
import { MOVE_KEYS, getMove, type MoveKey } from "../shared/moves";
import { parseJson, randomCode, randomToken, secondsBetween, sha256, toCsv } from "./util";
import simRoutes from "./sim/routes";
import type { SimParams } from "./sim/workflow";
export { SimWorkflow } from "./sim/workflow";

export interface Env {
  DB: D1Database;
  ANTHROPIC_API_KEY: string;
  MODEL?: string;
  /** If set, creating a class requires this code (stops strangers spending the API budget). */
  ADMIN_CODE?: string;
  /** "mock" runs without an API key, for local development and demos. */
  COACH_MODE?: string;
  /** Classroom simulations (public /simulation page). */
  SIM_WORKFLOW?: Workflow<SimParams>;
  /** Model for the simulated teacher and students (defaults to MODEL). */
  SIM_MODEL?: string;
  /** Most simulations that can be started in 24 hours (default 10). */
  SIM_DAILY_LIMIT?: string;
  /** Most model requests one simulation Workflow instance makes before handing over to a fresh one (default 40; the Free plan allows 50). */
  SIM_CALL_BUDGET?: string;
  /** Most new steps one simulation Workflow instance runs before handing over (default 200). */
  SIM_MAX_STEPS?: string;
  /** Not a binding: set by the simulation Workflow so the coach's requests are counted too. */
  SIM_FETCH?: typeof fetch;
}

type AppEnv = { Bindings: Env; Variables: { student: StudentRow; klass: ClassRow } };
type Ctx = Context<AppEnv>;

interface ClassRow {
  id: string;
  code: string;
  name: string;
  teacher_key_hash: string;
  research_enabled: number;
  consent_text: string | null;
  created_at: string;
}
interface TaskRow {
  id: string;
  class_id: string;
  title: string;
  subject: string;
  question: string;
  criteria: string;
  source_text: string | null;
  moves: string;
  active: number;
  created_at: string;
}
interface StudentRow {
  id: string;
  class_id: string;
  nickname: string;
  pin_hash: string;
  token_hash: string | null;
  anon_code: string;
  consent: number;
  level: number;
  level_locked: number;
  created_at: string;
}
interface CycleRow {
  id: string;
  student_id: string;
  task_id: string;
  status: string;
  level: number;
  started_at: string;
  performance_started_at: string | null;
  reflection_started_at: string | null;
  completed_at: string | null;
  prev_strategy: string | null;
  restated_task: string | null;
  goal: string | null;
  goal_type: string | null;
  planned_moves: string | null;
  strategy_plan: string | null;
  confidence_pre: number | null;
  interest_pre: number | null;
  predicted_criteria: number | null;
  current_move: string | null;
  done_moves: string;
  skipped_moves: string;
  final_answer: string | null;
  self_assessment: string | null;
  confidence_post: number | null;
  ai_assessment: string | null;
  attribution: string | null;
  attribution_note: string | null;
  satisfaction: number | null;
  next_strategy: string | null;
}
interface TurnRow {
  id: number;
  cycle_id: string;
  role: string;
  move: string | null;
  content: string;
  meta: string | null;
  created_at: string;
}

const DEFAULT_CONSENT =
  "This app records what you write, your ratings and how you use it, so your teacher can see your thinking. If your class is part of a research study, your work may be analysed using a code instead of your name. Your answers are sent to an AI service (Anthropic's Claude) to generate the coach's questions.";

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  if (err instanceof CoachError) return c.json({ error: err.message }, 502);
  if (err instanceof z.ZodError) return c.json({ error: "Some fields are missing or invalid.", issues: err.issues }, 400);
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const db = (c: Ctx) => c.env.DB;
const coach = (c: Ctx): Pick<Coach, "respond" | "hint" | "assess"> => {
  if (c.env.COACH_MODE === "mock") return new MockCoach();
  if (!c.env.ANTHROPIC_API_KEY) throw new HttpError(503, "The AI coach isn't configured yet (missing ANTHROPIC_API_KEY).");
  return new Coach(c.env.ANTHROPIC_API_KEY, c.env.MODEL || "claude-opus-5-5", c.env.SIM_FETCH);
};

function taskContext(t: TaskRow): TaskContext {
  return { subject: t.subject, question: t.question, criteria: parseJson<string[]>(t.criteria, []), source_text: t.source_text };
}

function bearer(c: Ctx): string | null {
  const h = c.req.header("Authorization");
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

app.get("/api/health", (c) => c.json({ ok: true }));

// ---------------------------------------------------------------------------
// Classes (teacher setup)
// ---------------------------------------------------------------------------

app.post("/api/classes", async (c) => {
  const body = z.object({ name: z.string().trim().min(1).max(100), admin_code: z.string().optional() }).parse(await c.req.json());
  // Anyone can create a class: this is a prototype to try out (Siva, 2026-12-12). admin_code is still accepted and ignored so older clients keep working.
  const id = crypto.randomUUID();
  const teacherKey = randomToken();
  let code = randomCode(6);
  for (let i = 0; i < 5; i++) {
    const exists = await db(c).prepare("SELECT 1 FROM classes WHERE code = ?").bind(code).first();
    if (!exists) break;
    code = randomCode(6);
  }
  await db(c)
    .prepare("INSERT INTO classes (id, code, name, teacher_key_hash, consent_text) VALUES (?, ?, ?, ?, ?)")
    .bind(id, code, body.name, await sha256(teacherKey), DEFAULT_CONSENT)
    .run();
  return c.json({ code, teacher_key: teacherKey });
});

app.get("/api/class/:code", async (c) => {
  const k = await db(c).prepare("SELECT name, consent_text FROM classes WHERE code = ?").bind(c.req.param("code").toUpperCase()).first<ClassRow>();
  if (!k) throw new HttpError(404, "No class with that code.");
  return c.json({ name: k.name, consent_text: k.consent_text || DEFAULT_CONSENT });
});

// ---------------------------------------------------------------------------
// Teacher API: Authorization: Bearer <teacher key>, X-Class-Code: <code>
// ---------------------------------------------------------------------------

app.use("/api/teacher/*", async (c, next) => {
  const key = bearer(c) ?? c.req.query("key") ?? null;
  const code = (c.req.header("X-Class-Code") ?? c.req.query("code") ?? "").toUpperCase();
  if (!key || !code) throw new HttpError(401, "Teacher sign-in needed.");
  const k = await db(c).prepare("SELECT * FROM classes WHERE code = ?").bind(code).first<ClassRow>();
  if (!k || k.teacher_key_hash !== (await sha256(key))) throw new HttpError(401, "Class code or teacher key is wrong.");
  c.set("klass", k);
  await next();
});

app.get("/api/teacher/class", async (c) => {
  const k = c.get("klass");
  const tasks = await db(c).prepare("SELECT * FROM tasks WHERE class_id = ? ORDER BY created_at DESC").bind(k.id).all<TaskRow>();
  const students = await db(c)
    .prepare(
      `SELECT s.id, s.nickname, s.anon_code, s.consent, s.level, s.level_locked, s.created_at,
        (SELECT COUNT(*) FROM cycles cy WHERE cy.student_id = s.id AND cy.status = 'done') AS cycles_done,
        (SELECT COUNT(*) FROM cycles cy WHERE cy.student_id = s.id AND cy.status != 'done') AS cycles_open
       FROM students s WHERE s.class_id = ? ORDER BY s.nickname`,
    )
    .bind(k.id)
    .all();
  const cycles = await db(c)
    .prepare(
      `SELECT cy.id, cy.student_id, cy.task_id, cy.status, cy.level, cy.started_at, cy.completed_at,
        cy.confidence_pre, cy.confidence_post, cy.predicted_criteria, cy.self_assessment, cy.ai_assessment,
        cy.attribution, cy.satisfaction, cy.skipped_moves,
        (SELECT COUNT(*) FROM hints h WHERE h.cycle_id = cy.id) AS hints_used
       FROM cycles cy JOIN students s ON s.id = cy.student_id WHERE s.class_id = ? ORDER BY cy.started_at DESC`,
    )
    .bind(k.id)
    .all<Record<string, unknown>>();
  return c.json({
    klass: { name: k.name, code: k.code, research_enabled: !!k.research_enabled, consent_text: k.consent_text || DEFAULT_CONSENT },
    tasks: tasks.results.map(serializeTask),
    students: students.results,
    cycles: cycles.results.map((r) => ({ ...r, ...cycleMeasures(r as unknown as CycleRow) })),
  });
});

app.patch("/api/teacher/class", async (c) => {
  const k = c.get("klass");
  const body = z
    .object({ name: z.string().trim().min(1).max(100).optional(), research_enabled: z.boolean().optional(), consent_text: z.string().max(4000).optional() })
    .parse(await c.req.json());
  await db(c)
    .prepare("UPDATE classes SET name = COALESCE(?, name), research_enabled = COALESCE(?, research_enabled), consent_text = COALESCE(?, consent_text) WHERE id = ?")
    .bind(body.name ?? null, body.research_enabled === undefined ? null : body.research_enabled ? 1 : 0, body.consent_text ?? null, k.id)
    .run();
  return c.json({ ok: true });
});

const TaskInput = z.object({
  title: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(80),
  question: z.string().trim().min(5).max(1000),
  criteria: z.array(z.string().trim().min(1).max(300)).min(1).max(6),
  source_text: z.string().max(20000).nullable().optional(),
  moves: z.array(z.enum(MOVE_KEYS as [MoveKey, ...MoveKey[]])).min(2),
  active: z.boolean().optional(),
});

function serializeTask(t: TaskRow) {
  return { ...t, criteria: parseJson<string[]>(t.criteria, []), moves: parseJson<string[]>(t.moves, []), active: !!t.active };
}

app.post("/api/teacher/tasks", async (c) => {
  const k = c.get("klass");
  const body = TaskInput.parse(await c.req.json());
  const id = crypto.randomUUID();
  await db(c)
    .prepare("INSERT INTO tasks (id, class_id, title, subject, question, criteria, source_text, moves, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, k.id, body.title, body.subject, body.question, JSON.stringify(body.criteria), body.source_text || null, JSON.stringify(body.moves), body.active === false ? 0 : 1)
    .run();
  return c.json({ id });
});

app.patch("/api/teacher/tasks/:id", async (c) => {
  const k = c.get("klass");
  const body = TaskInput.partial().parse(await c.req.json());
  const t = await db(c).prepare("SELECT * FROM tasks WHERE id = ? AND class_id = ?").bind(c.req.param("id"), k.id).first<TaskRow>();
  if (!t) throw new HttpError(404, "Task not found.");
  await db(c)
    .prepare("UPDATE tasks SET title = ?, subject = ?, question = ?, criteria = ?, source_text = ?, moves = ?, active = ? WHERE id = ?")
    .bind(
      body.title ?? t.title,
      body.subject ?? t.subject,
      body.question ?? t.question,
      body.criteria ? JSON.stringify(body.criteria) : t.criteria,
      body.source_text === undefined ? t.source_text : body.source_text || null,
      body.moves ? JSON.stringify(body.moves) : t.moves,
      body.active === undefined ? t.active : body.active ? 1 : 0,
      t.id,
    )
    .run();
  return c.json({ ok: true });
});

app.patch("/api/teacher/students/:id", async (c) => {
  const k = c.get("klass");
  const body = z.object({ level: z.number().int().min(1).max(4).optional(), level_locked: z.boolean().optional() }).parse(await c.req.json());
  await db(c)
    .prepare("UPDATE students SET level = COALESCE(?, level), level_locked = COALESCE(?, level_locked) WHERE id = ? AND class_id = ?")
    .bind(body.level ?? null, body.level_locked === undefined ? null : body.level_locked ? 1 : 0, c.req.param("id"), k.id)
    .run();
  return c.json({ ok: true });
});

app.get("/api/teacher/cycles/:id", async (c) => {
  const k = c.get("klass");
  const cy = await db(c)
    .prepare("SELECT cy.* FROM cycles cy JOIN students s ON s.id = cy.student_id WHERE cy.id = ? AND s.class_id = ?")
    .bind(c.req.param("id"), k.id)
    .first<CycleRow>();
  if (!cy) throw new HttpError(404, "Cycle not found.");
  return c.json(await fullCycle(c, cy, true));
});

/** Research export: one row per cycle with every SRL measure. */
app.get("/api/teacher/export/cycles.csv", async (c) => {
  const k = c.get("klass");
  const rows = await db(c)
    .prepare(
      `SELECT cy.*, s.anon_code, s.nickname, s.consent, t.title AS task_title, t.subject AS task_subject,
        (SELECT COUNT(*) FROM hints h WHERE h.cycle_id = cy.id) AS hints_used,
        (SELECT COUNT(*) FROM turns tu WHERE tu.cycle_id = cy.id AND tu.role = 'student') AS student_turns,
        (SELECT COUNT(*) FROM checkins ch WHERE ch.cycle_id = cy.id) AS checkins,
        (SELECT AVG(effort) FROM checkins ch WHERE ch.cycle_id = cy.id) AS mean_effort,
        (SELECT AVG(on_track) FROM checkins ch WHERE ch.cycle_id = cy.id) AS mean_on_track,
        (SELECT SUM(need_help) FROM checkins ch WHERE ch.cycle_id = cy.id) AS help_requests_in_checkins,
        (SELECT GROUP_CONCAT(feeling, '|') FROM checkins ch WHERE ch.cycle_id = cy.id) AS feelings
       FROM cycles cy JOIN students s ON s.id = cy.student_id JOIN tasks t ON t.id = cy.task_id
       WHERE s.class_id = ? ORDER BY s.anon_code, cy.started_at`,
    )
    .bind(k.id)
    .all<CycleRow & Record<string, unknown>>();
  const research = c.req.query("research") === "1";
  const out = rows.results
    .filter((r) => !research || r.consent)
    .map((r) => {
      const m = cycleMeasures(r);
      return {
        student: research ? r.anon_code : r.nickname,
        cycle_id: r.id,
        task: r.task_title,
        subject: r.task_subject,
        status: r.status,
        scaffold_level: r.level,
        started_at: r.started_at,
        completed_at: r.completed_at,
        forethought_seconds: secondsBetween(r.started_at, r.performance_started_at),
        performance_seconds: secondsBetween(r.performance_started_at, r.reflection_started_at),
        reflection_seconds: secondsBetween(r.reflection_started_at, r.completed_at),
        goal_type: r.goal_type,
        goal: r.goal,
        restated_task: r.restated_task,
        planned_moves: parseJson<string[]>(r.planned_moves, []).join("|"),
        used_previous_strategy: r.prev_strategy ? 1 : 0,
        confidence_pre: r.confidence_pre,
        confidence_post: r.confidence_post,
        confidence_change: m.confidence_change,
        interest_pre: r.interest_pre,
        criteria_count: m.criteria_count,
        predicted_criteria_met: r.predicted_criteria,
        self_assessed_met: m.self_met,
        ai_evidence_clear: m.ai_clear,
        calibration_prediction_vs_self: m.calibration_pred_self,
        calibration_self_vs_ai: m.calibration_self_ai,
        moves_completed: parseJson<string[]>(r.done_moves, []).length,
        moves_skipped: parseJson<string[]>(r.skipped_moves, []).length,
        student_turns: r.student_turns,
        hints_used: r.hints_used,
        checkins: r.checkins,
        mean_effort: r.mean_effort,
        mean_on_track: r.mean_on_track,
        help_requests_in_checkins: r.help_requests_in_checkins,
        feelings: r.feelings,
        attribution: r.attribution,
        attribution_controllable: m.attribution_controllable,
        satisfaction: r.satisfaction,
        next_strategy: r.next_strategy,
        final_answer: r.final_answer,
      };
    });
  return new Response(toCsv(out), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${k.code}-cycles.csv"` },
  });
});

/** Research export: every turn, hint and check-in as a timestamped event log (trace data). */
app.get("/api/teacher/export/events.csv", async (c) => {
  const k = c.get("klass");
  const research = c.req.query("research") === "1";
  const rows = await db(c)
    .prepare(
      `SELECT * FROM (
         SELECT s.anon_code, s.nickname, s.consent, tu.cycle_id, tu.created_at AS at, 'turn' AS kind, tu.role AS detail, tu.move, tu.content AS text, tu.meta
           FROM turns tu JOIN cycles cy ON cy.id = tu.cycle_id JOIN students s ON s.id = cy.student_id WHERE s.class_id = ?1
         UNION ALL
         SELECT s.anon_code, s.nickname, s.consent, h.cycle_id, h.created_at, 'hint', 'rung ' || h.rung, h.move, h.content, NULL
           FROM hints h JOIN cycles cy ON cy.id = h.cycle_id JOIN students s ON s.id = cy.student_id WHERE s.class_id = ?1
         UNION ALL
         SELECT s.anon_code, s.nickname, s.consent, ch.cycle_id, ch.created_at, 'checkin',
                'on_track=' || ch.on_track || ' effort=' || ch.effort || ' feeling=' || ch.feeling || ' need_help=' || ch.need_help, NULL, NULL, NULL
           FROM checkins ch JOIN cycles cy ON cy.id = ch.cycle_id JOIN students s ON s.id = cy.student_id WHERE s.class_id = ?1
       ) ORDER BY cycle_id, at`,
    )
    .bind(k.id)
    .all<Record<string, unknown>>();
  const out = rows.results
    .filter((r) => !research || r.consent)
    .map((r) => ({
      student: research ? r.anon_code : r.nickname,
      cycle_id: r.cycle_id,
      at: r.at,
      kind: r.kind,
      detail: r.detail,
      move: r.move,
      text: r.text,
      meta: r.meta,
    }));
  return new Response(toCsv(out), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${k.code}-events.csv"` },
  });
});

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

app.post("/api/student/join", async (c) => {
  const body = z
    .object({
      code: z.string().trim().min(4).max(10),
      nickname: z.string().trim().min(1).max(30),
      pin: z.string().regex(/^\d{4}$/, "PIN must be 4 digits"),
      consent: z.boolean().optional(),
    })
    .parse(await c.req.json());
  const k = await db(c).prepare("SELECT * FROM classes WHERE code = ?").bind(body.code.toUpperCase()).first<ClassRow>();
  if (!k) throw new HttpError(404, "No class with that code.");
  const pinHash = await sha256(`${k.id}:${body.pin}`);
  const token = randomToken();
  const existing = await db(c)
    .prepare("SELECT * FROM students WHERE class_id = ? AND nickname = ? COLLATE NOCASE")
    .bind(k.id, body.nickname)
    .first<StudentRow>();
  if (existing) {
    if (existing.pin_hash !== pinHash) throw new HttpError(401, "That nickname is taken in this class, or the PIN is wrong.");
    await db(c).prepare("UPDATE students SET token_hash = ? WHERE id = ?").bind(await sha256(token), existing.id).run();
    return c.json({ token, returning: true });
  }
  if (body.consent !== true) throw new HttpError(400, "Please read and agree to how your work is used before joining.");
  await db(c)
    .prepare("INSERT INTO students (id, class_id, nickname, pin_hash, token_hash, anon_code, consent) VALUES (?, ?, ?, ?, ?, ?, 1)")
    .bind(crypto.randomUUID(), k.id, body.nickname, pinHash, await sha256(token), `S-${randomCode(5)}`)
    .run();
  return c.json({ token, returning: false });
});

app.use("/api/student/me", studentAuth);
app.use("/api/cycles/*", studentAuth);
app.use("/api/cycles", studentAuth);

async function studentAuth(c: Ctx, next: () => Promise<void>) {
  const token = bearer(c);
  if (!token) throw new HttpError(401, "Please join your class first.");
  const s = await db(c).prepare("SELECT * FROM students WHERE token_hash = ?").bind(await sha256(token)).first<StudentRow>();
  if (!s) throw new HttpError(401, "Your session has expired. Please sign in again.");
  c.set("student", s);
  await next();
}

app.get("/api/student/me", async (c) => {
  const s = c.get("student");
  const k = await db(c).prepare("SELECT name, code FROM classes WHERE id = ?").bind(s.class_id).first<ClassRow>();
  const tasks = await db(c).prepare("SELECT * FROM tasks WHERE class_id = ? AND active = 1 ORDER BY created_at DESC").bind(s.class_id).all<TaskRow>();
  const cycles = await db(c)
    .prepare(
      `SELECT cy.id, cy.task_id, cy.status, cy.level, cy.started_at, cy.completed_at, cy.confidence_pre, cy.confidence_post,
        cy.predicted_criteria, cy.self_assessment, cy.next_strategy, cy.attribution, t.title AS task_title
       FROM cycles cy JOIN tasks t ON t.id = cy.task_id WHERE cy.student_id = ? ORDER BY cy.started_at DESC`,
    )
    .bind(s.id)
    .all<CycleRow & { task_title: string }>();
  const lastDone = cycles.results.find((cy) => cy.status === "done");
  return c.json({
    student: { nickname: s.nickname, level: s.level },
    klass: { name: k?.name, code: k?.code },
    tasks: tasks.results.map(serializeTask),
    cycles: cycles.results.map((cy) => ({
      id: cy.id,
      task_id: cy.task_id,
      task_title: cy.task_title,
      status: cy.status,
      level: cy.level,
      started_at: cy.started_at,
      completed_at: cy.completed_at,
      confidence_pre: cy.confidence_pre,
      confidence_post: cy.confidence_post,
      next_strategy: cy.next_strategy,
      ...cycleMeasures(cy),
    })),
    last_strategy: lastDone?.next_strategy ?? null,
  });
});

app.post("/api/cycles", async (c) => {
  const s = c.get("student");
  const { task_id } = z.object({ task_id: z.string() }).parse(await c.req.json());
  const t = await db(c).prepare("SELECT * FROM tasks WHERE id = ? AND class_id = ? AND active = 1").bind(task_id, s.class_id).first<TaskRow>();
  if (!t) throw new HttpError(404, "That task isn't available.");
  const open = await db(c).prepare("SELECT id FROM cycles WHERE student_id = ? AND task_id = ? AND status != 'done'").bind(s.id, t.id).first<{ id: string }>();
  if (open) return c.json({ id: open.id });
  const last = await db(c)
    .prepare("SELECT next_strategy FROM cycles WHERE student_id = ? AND status = 'done' ORDER BY completed_at DESC LIMIT 1")
    .bind(s.id)
    .first<{ next_strategy: string | null }>();
  const id = crypto.randomUUID();
  await db(c)
    .prepare("INSERT INTO cycles (id, student_id, task_id, level, prev_strategy) VALUES (?, ?, ?, ?, ?)")
    .bind(id, s.id, t.id, s.level, last?.next_strategy ?? null)
    .run();
  return c.json({ id });
});

async function loadCycle(c: Ctx): Promise<{ cy: CycleRow; task: TaskRow }> {
  const s = c.get("student");
  const cy = await db(c).prepare("SELECT * FROM cycles WHERE id = ? AND student_id = ?").bind(c.req.param("id"), s.id).first<CycleRow>();
  if (!cy) throw new HttpError(404, "Session not found.");
  const task = await db(c).prepare("SELECT * FROM tasks WHERE id = ?").bind(cy.task_id).first<TaskRow>();
  if (!task) throw new HttpError(404, "Task not found.");
  return { cy, task };
}

async function fullCycle(c: Ctx, cy: CycleRow, forTeacher: boolean) {
  const task = await db(c).prepare("SELECT * FROM tasks WHERE id = ?").bind(cy.task_id).first<TaskRow>();
  const turns = await db(c).prepare("SELECT * FROM turns WHERE cycle_id = ? ORDER BY id").bind(cy.id).all<TurnRow>();
  const map = await db(c).prepare("SELECT slot, content FROM map_entries WHERE cycle_id = ?").bind(cy.id).all<{ slot: string; content: string }>();
  const hints = await db(c).prepare("SELECT move, rung, content, created_at FROM hints WHERE cycle_id = ? ORDER BY id").bind(cy.id).all();
  const checkins = await db(c).prepare("SELECT * FROM checkins WHERE cycle_id = ? ORDER BY id").bind(cy.id).all();
  let student: unknown = undefined;
  if (forTeacher) {
    student = await db(c).prepare("SELECT nickname, anon_code, level FROM students WHERE id = ?").bind(cy.student_id).first();
  }
  return {
    cycle: {
      ...cy,
      planned_moves: parseJson<string[]>(cy.planned_moves, []),
      done_moves: parseJson<string[]>(cy.done_moves, []),
      skipped_moves: parseJson<string[]>(cy.skipped_moves, []),
      self_assessment: parseJson(cy.self_assessment, null),
      ai_assessment: parseJson(cy.ai_assessment, null),
      ...cycleMeasures(cy),
    },
    task: task ? serializeTask(task) : null,
    turns: turns.results.map((t) => {
      const meta = parseJson<Record<string, unknown>>(t.meta, {});
      if (!forTeacher) delete meta.teacher_note;
      return { id: t.id, role: t.role, move: t.move, content: t.content, meta, created_at: t.created_at };
    }),
    map: Object.fromEntries(map.results.map((m) => [m.slot, m.content])),
    hints: hints.results,
    checkins: checkins.results,
    student,
  };
}

app.get("/api/cycles/:id", async (c) => {
  const { cy } = await loadCycle(c);
  return c.json(await fullCycle(c, cy, false));
});

// --- Forethought ----------------------------------------------------------

app.post("/api/cycles/:id/forethought", async (c) => {
  const { cy, task } = await loadCycle(c);
  if (cy.status !== "forethought") throw new HttpError(409, "Planning is already done for this session.");
  const allowed = parseJson<string[]>(task.moves, []);
  const body = z
    .object({
      restated_task: z.string().trim().min(5).max(1000),
      goal: z.string().trim().min(3).max(500),
      goal_type: z.enum(["mastery", "performance", "completion"]),
      planned_moves: z.array(z.string()).min(1),
      strategy_plan: z.string().trim().max(500).optional(),
      confidence_pre: z.number().int().min(1).max(5),
      interest_pre: z.number().int().min(1).max(5),
      predicted_criteria: z.number().int().min(0).max(10),
    })
    .parse(await c.req.json());
  // Keep the student's chosen order, then append any allowed moves they left out so the cycle covers the task.
  const ordered = [...body.planned_moves.filter((m) => allowed.includes(m)), ...allowed.filter((m) => !body.planned_moves.includes(m))];
  await db(c)
    .prepare(
      `UPDATE cycles SET status = 'performance', performance_started_at = datetime('now'), restated_task = ?, goal = ?, goal_type = ?,
        planned_moves = ?, strategy_plan = ?, confidence_pre = ?, interest_pre = ?, predicted_criteria = ?, current_move = 'initial' WHERE id = ?`,
    )
    .bind(body.restated_task, body.goal, body.goal_type, JSON.stringify(ordered), body.strategy_plan ?? null, body.confidence_pre, body.interest_pre, body.predicted_criteria, cy.id)
    .run();
  await addTurn(c, cy.id, "card", "initial", "Start by giving your first answer to the question, in a sentence or two. It doesn't need to be perfect: it's the starting point you'll test.", {
    kind: "initial",
  });
  return c.json({ ok: true });
});

// --- Performance ----------------------------------------------------------

async function addTurn(c: Ctx, cycleId: string, role: string, move: string | null, content: string, meta: Record<string, unknown> = {}) {
  await db(c).prepare("INSERT INTO turns (cycle_id, role, move, content, meta) VALUES (?, ?, ?, ?, ?)").bind(cycleId, role, move, content, JSON.stringify(meta)).run();
}

async function getTurns(c: Ctx, cycleId: string): Promise<Turn[]> {
  const r = await db(c).prepare("SELECT role, move, content FROM turns WHERE cycle_id = ? ORDER BY id").bind(cycleId).all<Turn>();
  return r.results;
}

function remainingMoves(cy: CycleRow, excluding: string | null): MoveKey[] {
  const planned = parseJson<MoveKey[]>(cy.planned_moves, []);
  const done = parseJson<string[]>(cy.done_moves, []);
  return planned.filter((m) => !done.includes(m) && m !== excluding);
}

/**
 * Cards shown when a student enters a move. This is where the scaffolding fades
 * (Zimmerman & Kitsantas): worked example -> guided question -> named move -> student's choice.
 */
async function enterMove(c: Ctx, cy: CycleRow, move: MoveKey, aiQuestion: string | null) {
  const m = getMove(move)!;
  if (cy.level <= 1) {
    await addTurn(c, cy.id, "card", move, m.instruction, { kind: "example", move, example: m.example, why: m.why });
    if (aiQuestion) await addTurn(c, cy.id, "coach", move, aiQuestion, { kind: "question" });
  } else if (cy.level === 2) {
    if (aiQuestion) await addTurn(c, cy.id, "coach", move, aiQuestion, { kind: "question" });
    await addTurn(c, cy.id, "card", move, m.instruction, { kind: "why", move, why: m.why });
  } else {
    await addTurn(c, cy.id, "card", move, m.instruction, { kind: "instruction", move });
  }
  await db(c).prepare("UPDATE cycles SET current_move = ? WHERE id = ?").bind(move, cy.id).run();
}

async function finishMove(c: Ctx, cy: CycleRow, current: string, skipped: boolean, aiQuestion: string | null) {
  const done = parseJson<string[]>(cy.done_moves, []);
  const skippedList = parseJson<string[]>(cy.skipped_moves, []);
  if (current !== "initial" && !done.includes(current)) done.push(current);
  if (skipped && !skippedList.includes(current)) skippedList.push(current);
  await db(c).prepare("UPDATE cycles SET done_moves = ?, skipped_moves = ? WHERE id = ?").bind(JSON.stringify(done), JSON.stringify(skippedList), cy.id).run();
  const updated: CycleRow = { ...cy, done_moves: JSON.stringify(done), skipped_moves: JSON.stringify(skippedList) };
  const remaining = remainingMoves(updated, null);
  if (remaining.length === 0) {
    await db(c).prepare("UPDATE cycles SET current_move = 'final' WHERE id = ?").bind(cy.id).run();
    await addTurn(
      c,
      cy.id,
      "card",
      "final",
      "You've worked through every Socratic question. Look at your map, then rewrite your answer to the question in your own words: more precise, better supported and more balanced than your first one.",
      { kind: "final" },
    );
  } else if (cy.level >= 4) {
    await db(c).prepare("UPDATE cycles SET current_move = 'choose' WHERE id = ?").bind(cy.id).run();
    await addTurn(c, cy.id, "card", null, "Your call: which Socratic question will strengthen your answer most right now?", { kind: "choose", options: remaining });
  } else {
    await enterMove(c, updated, remaining[0], aiQuestion);
  }
}

app.post("/api/cycles/:id/respond", async (c) => {
  const { cy, task } = await loadCycle(c);
  const { text } = z.object({ text: z.string().trim().min(1).max(3000) }).parse(await c.req.json());
  if (cy.status !== "performance") throw new HttpError(409, "This session isn't in the thinking stage.");
  const current = cy.current_move ?? "initial";
  if (current === "choose") throw new HttpError(409, "Choose your next question first.");
  if (current === "final") throw new HttpError(409, "Write your final answer in the final answer box.");

  await addTurn(c, cy.id, "student", current, text);
  const remaining = remainingMoves(cy, current);
  const nextMove = cy.level >= 4 ? null : (remaining[0] ?? null);
  const lastCheckin = await db(c)
    .prepare("SELECT on_track, effort, feeling, need_help FROM checkins WHERE cycle_id = ? ORDER BY id DESC LIMIT 1")
    .bind(cy.id)
    .first<{ on_track: number; effort: number; feeling: string; need_help: number }>();

  const reply = await coach(c).respond({
    task: taskContext(task),
    level: cy.level,
    currentMove: current,
    nextMove,
    turns: await getTurns(c, cy.id),
    studentText: text,
    goal: cy.goal,
    lastCheckin: lastCheckin
      ? `on track ${["", "no", "partly", "yes"][lastCheckin.on_track]}, effort ${lastCheckin.effort}/5, feeling ${lastCheckin.feeling}${lastCheckin.need_help ? ", wants help" : ""}`
      : null,
  });

  const satisfied = current === "initial" ? true : reply.move_satisfied;
  await addTurn(c, cy.id, "coach", current, reply.observation, { kind: "observation", move_satisfied: satisfied, teacher_note: reply.teacher_note });

  if (satisfied) {
    await db(c)
      .prepare("INSERT INTO map_entries (cycle_id, slot, content) VALUES (?, ?, ?) ON CONFLICT(cycle_id, slot) DO UPDATE SET content = excluded.content, updated_at = datetime('now')")
      .bind(cy.id, current, reply.map_entry?.trim() || text)
      .run();
    // The AI's opening question for the next move is only shown at levels 1-2 (or as the prompt for the final answer).
    await finishMove(c, cy, current, false, cy.level <= 2 ? reply.question : null);
  } else {
    await addTurn(c, cy.id, "coach", current, reply.question, { kind: "question" });
  }
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json(await fullCycle(c, fresh!, false));
});

/** Level 4: the student chooses the next move themselves. */
app.post("/api/cycles/:id/choose", async (c) => {
  const { cy } = await loadCycle(c);
  const { move } = z.object({ move: z.string() }).parse(await c.req.json());
  if (cy.current_move !== "choose") throw new HttpError(409, "There's no move to choose right now.");
  if (!remainingMoves(cy, null).includes(move as MoveKey)) throw new HttpError(400, "That question isn't available.");
  await addTurn(c, cy.id, "student", null, `I'll work on: ${getMove(move)!.name}`, { kind: "chose", move });
  await enterMove(c, cy, move as MoveKey, null);
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json(await fullCycle(c, fresh!, false));
});

/** The student decides to move on from a move without finishing it (a logged regulation choice). */
app.post("/api/cycles/:id/skip", async (c) => {
  const { cy } = await loadCycle(c);
  const current = cy.current_move;
  if (cy.status !== "performance" || !current || !getMove(current)) throw new HttpError(409, "Nothing to move on from.");
  const last = await db(c)
    .prepare("SELECT content FROM turns WHERE cycle_id = ? AND role = 'student' AND move = ? ORDER BY id DESC LIMIT 1")
    .bind(cy.id, current)
    .first<{ content: string }>();
  if (last) {
    await db(c)
      .prepare("INSERT INTO map_entries (cycle_id, slot, content) VALUES (?, ?, ?) ON CONFLICT(cycle_id, slot) DO UPDATE SET content = excluded.content")
      .bind(cy.id, current, `(unfinished) ${last.content}`)
      .run();
  }
  await addTurn(c, cy.id, "card", current, `You chose to move on from "${getMove(current)!.name}" for now. It's marked unfinished on your map.`, { kind: "skipped" });
  await finishMove(c, cy, current, true, null);
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json(await fullCycle(c, fresh!, false));
});

/** Help-seeking ladder: nudge, analogous example, then the worked example. */
app.post("/api/cycles/:id/hint", async (c) => {
  const { cy, task } = await loadCycle(c);
  const move = cy.current_move;
  if (cy.status !== "performance" || !move || !getMove(move)) throw new HttpError(409, "Hints are available while you're working on a Socratic question.");
  const used = await db(c).prepare("SELECT COUNT(*) AS n FROM hints WHERE cycle_id = ? AND move = ?").bind(cy.id, move).first<{ n: number }>();
  const rung = Math.min((used?.n ?? 0) + 1, 3) as 1 | 2 | 3;
  let content: string;
  if (rung === 3) {
    const ex = getMove(move)!.example;
    content = `Worked example on a different question. Claim: "${ex.claim}" Answer to this question: "${ex.answer}" Now try it on your own answer.`;
  } else {
    content = await coach(c).hint({ task: taskContext(task), move: move as MoveKey, rung, turns: await getTurns(c, cy.id) });
  }
  await db(c).prepare("INSERT INTO hints (cycle_id, move, rung, content) VALUES (?, ?, ?, ?)").bind(cy.id, move, rung, content).run();
  await addTurn(c, cy.id, "card", move, content, { kind: "hint", rung });
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json(await fullCycle(c, fresh!, false));
});

/** Monitoring check-in (Pintrich's monitoring phase: cognition, motivation/affect, behaviour). */
app.post("/api/cycles/:id/checkin", async (c) => {
  const { cy } = await loadCycle(c);
  const body = z
    .object({
      on_track: z.number().int().min(1).max(3),
      effort: z.number().int().min(1).max(5),
      feeling: z.enum(["confident", "curious", "ok", "confused", "frustrated", "bored"]),
      need_help: z.boolean(),
    })
    .parse(await c.req.json());
  const n = await db(c).prepare("SELECT COUNT(*) AS n FROM turns WHERE cycle_id = ? AND role = 'student'").bind(cy.id).first<{ n: number }>();
  await db(c)
    .prepare("INSERT INTO checkins (cycle_id, after_turn, on_track, effort, feeling, need_help) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(cy.id, n?.n ?? 0, body.on_track, body.effort, body.feeling, body.need_help ? 1 : 0)
    .run();
  return c.json({ ok: true });
});

app.post("/api/cycles/:id/final", async (c) => {
  const { cy } = await loadCycle(c);
  const { final_answer } = z.object({ final_answer: z.string().trim().min(10).max(4000) }).parse(await c.req.json());
  if (cy.status !== "performance" || cy.current_move !== "final") throw new HttpError(409, "Finish the Socratic questions first.");
  await db(c)
    .prepare("INSERT INTO map_entries (cycle_id, slot, content) VALUES (?, 'final', ?) ON CONFLICT(cycle_id, slot) DO UPDATE SET content = excluded.content")
    .bind(cy.id, final_answer)
    .run();
  await db(c).prepare("UPDATE cycles SET status = 'reflection', reflection_started_at = datetime('now'), final_answer = ? WHERE id = ?").bind(final_answer, cy.id).run();
  return c.json({ ok: true });
});

// --- Self-reflection ------------------------------------------------------

/** Self-judgement first, then the coach's view, so the student's own evaluation isn't anchored. */
app.post("/api/cycles/:id/assess", async (c) => {
  const { cy, task } = await loadCycle(c);
  if (cy.status !== "reflection") throw new HttpError(409, "Write your final answer first.");
  const body = z
    .object({
      self_assessment: z.array(z.object({ criterion: z.string(), rating: z.enum(["met", "partly", "not_yet"]), evidence: z.string().max(1000) })),
      confidence_post: z.number().int().min(1).max(5),
    })
    .parse(await c.req.json());
  const map = await db(c).prepare("SELECT slot, content FROM map_entries WHERE cycle_id = ?").bind(cy.id).all<{ slot: string; content: string }>();
  const initial = map.results.find((m) => m.slot === "initial")?.content ?? "";
  await db(c).prepare("UPDATE cycles SET self_assessment = ?, confidence_post = ? WHERE id = ?").bind(JSON.stringify(body.self_assessment), body.confidence_post, cy.id).run();
  const assessment = await coach(c).assess({
    task: taskContext(task),
    initialAnswer: initial,
    finalAnswer: cy.final_answer ?? "",
    mapEntries: map.results,
    selfAssessment: body.self_assessment,
  });
  await db(c).prepare("UPDATE cycles SET ai_assessment = ? WHERE id = ?").bind(JSON.stringify(assessment), cy.id).run();
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json(await fullCycle(c, fresh!, false));
});

app.post("/api/cycles/:id/reflect", async (c) => {
  const { cy } = await loadCycle(c);
  if (cy.status !== "reflection" || !cy.ai_assessment) throw new HttpError(409, "Assess your answer first.");
  const body = z
    .object({
      attribution: z.enum(["strategy", "effort", "knowledge", "ability", "task", "luck"]),
      attribution_note: z.string().max(1000).optional(),
      satisfaction: z.number().int().min(1).max(5),
      next_strategy: z.string().trim().min(5).max(500),
    })
    .parse(await c.req.json());
  await db(c)
    .prepare("UPDATE cycles SET status = 'done', completed_at = datetime('now'), attribution = ?, attribution_note = ?, satisfaction = ?, next_strategy = ? WHERE id = ?")
    .bind(body.attribution, body.attribution_note ?? null, body.satisfaction, body.next_strategy, cy.id)
    .run();
  const levelChange = await adjustLevel(c, cy.student_id);
  const fresh = await db(c).prepare("SELECT * FROM cycles WHERE id = ?").bind(cy.id).first<CycleRow>();
  return c.json({ ...(await fullCycle(c, fresh!, false)), level_change: levelChange });
});

/**
 * Fading support: move up a scaffold level after two independent cycles in a row
 * (at most one hint, nothing skipped); move down after a cycle that needed a lot of help.
 */
async function adjustLevel(c: Ctx, studentId: string): Promise<{ from: number; to: number } | null> {
  const s = await db(c).prepare("SELECT * FROM students WHERE id = ?").bind(studentId).first<StudentRow>();
  if (!s || s.level_locked) return null;
  const recent = await db(c)
    .prepare(
      `SELECT cy.skipped_moves, (SELECT COUNT(*) FROM hints h WHERE h.cycle_id = cy.id) AS hints
       FROM cycles cy WHERE cy.student_id = ? AND cy.status = 'done' ORDER BY cy.completed_at DESC LIMIT 2`,
    )
    .bind(studentId)
    .all<{ skipped_moves: string; hints: number }>();
  const independent = (r: { skipped_moves: string; hints: number }) => r.hints <= 1 && parseJson<string[]>(r.skipped_moves, []).length === 0;
  const struggled = (r: { skipped_moves: string; hints: number }) => r.hints >= 4 || parseJson<string[]>(r.skipped_moves, []).length >= 2;
  let to = s.level;
  if (recent.results.length === 2 && recent.results.every(independent)) to = Math.min(4, s.level + 1);
  else if (recent.results[0] && struggled(recent.results[0])) to = Math.max(1, s.level - 1);
  if (to === s.level) return null;
  await db(c).prepare("UPDATE students SET level = ? WHERE id = ?").bind(to, studentId).run();
  return { from: s.level, to };
}

/** Derived SRL measures for one cycle (calibration, confidence change, attribution type). */
function cycleMeasures(cy: Pick<CycleRow, "self_assessment" | "ai_assessment" | "predicted_criteria" | "confidence_pre" | "confidence_post" | "attribution">) {
  const self = parseJson<{ rating: string }[]>(cy.self_assessment, []);
  const ai = parseJson<{ criteria?: { evidence_seen: string }[] }>(cy.ai_assessment, {});
  const selfMet = self.length ? self.filter((s) => s.rating === "met").length : null;
  const aiClear = ai.criteria ? ai.criteria.filter((x) => x.evidence_seen === "clear").length : null;
  return {
    criteria_count: self.length || null,
    self_met: selfMet,
    ai_clear: aiClear,
    calibration_pred_self: selfMet !== null && cy.predicted_criteria !== null ? cy.predicted_criteria - selfMet : null,
    calibration_self_ai: selfMet !== null && aiClear !== null ? selfMet - aiClear : null,
    confidence_change: cy.confidence_pre !== null && cy.confidence_post !== null ? cy.confidence_post - cy.confidence_pre : null,
    attribution_controllable: cy.attribution ? (["strategy", "effort", "knowledge"].includes(cy.attribution) ? 1 : 0) : null,
  };
}

app.route("/api/sim", simRoutes as unknown as Hono<AppEnv>);

app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

export default app;
