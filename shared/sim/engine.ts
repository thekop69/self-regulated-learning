// Runs a whole classroom simulation through the app's API:
// teacher sets up -> each student persona runs full SRL cycles -> teacher reviews.
//
// It is written so it can run inside a Cloudflare Workflow: every call that touches
// the app or a model is wrapped in `step(name, fn)`, which the Workflow makes durable,
// and everything between steps is deterministic. On the command line `step` just runs fn.
import {
  Assess,
  Checkin,
  Choose,
  Final,
  Forethought,
  Reflect,
  Review,
  Step,
  TEACHER_SYSTEM,
  TaskDesign,
  designPrompt,
  reviewPrompt,
  studentPrompts,
  studentSystem,
  type Ask,
  type AssessT,
  type CheckinT,
  type ChooseT,
  type FinalT,
  type ForethoughtT,
  type ReflectT,
  type ReviewT,
  type StepT,
  type TaskDesignT,
  type View,
} from "./agents";
import { StudentClient, TeacherClient, fit, type Fetcher, type SimCycle, type SimTask, type SimTurn } from "./client";
import { RefusalError } from "./llm";
import { PERSONAS, WOBBLES, type Persona, type PersonaKey } from "./personas";

export interface SimOptions {
  tasks: number;
  subjects?: string[];
  personas: PersonaKey[];
  /** Cycles per student; defaults to the number of tasks (one per task, in order). */
  cycles?: number;
  /** Override the teacher's starting support level. */
  level?: number | null;
  seed?: number;
  context?: string;
}

/**
 * Thrown by a `step` when this process should stop and let a fresh one carry on
 * (a Cloudflare Workflow instance near its request limit). Not a failure.
 */
export class HandoffError extends Error {
  constructor(
    message: string,
    /** A step that failed and should be tried once more by the next instance. */
    public retry?: string,
  ) {
    super(message);
    this.name = "HandoffError";
  }
}

export type EmitFn = (key: string, actor: string, kind: string, data: unknown) => Promise<void>;
export type StepFn = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

export interface Brains {
  student: {
    forethought(v: View): Promise<ForethoughtT>;
    step(v: View): Promise<StepT>;
    checkin(v: View): Promise<CheckinT>;
    choose(v: View, options: string[]): Promise<ChooseT>;
    final(v: View): Promise<FinalT>;
    assess(v: View): Promise<AssessT>;
    reflect(v: View): Promise<ReflectT>;
  };
  teacher: {
    design(count: number, subjects?: string[], context?: string): Promise<TaskDesignT>;
    review(byStudent: Record<string, SimCycle[]>): Promise<ReviewT>;
  };
}

export function llmBrains(ask: Ask): Brains {
  const s = (v: View) => studentSystem(v.persona);
  const n = (v: View, what: string) => `${v.persona.nickname}:${what}`;
  return {
    student: {
      forethought: (v) => ask({ system: s(v), prompt: studentPrompts.forethought(v), schema: Forethought, label: n(v, "forethought") }),
      step: (v) => ask({ system: s(v), prompt: studentPrompts.step(v), schema: Step, label: n(v, "step") }),
      checkin: (v) => ask({ system: s(v), prompt: studentPrompts.checkin(v), schema: Checkin, label: n(v, "checkin") }),
      choose: (v, o) => ask({ system: s(v), prompt: studentPrompts.choose(v, o), schema: Choose, label: n(v, "choose") }),
      final: (v) => ask({ system: s(v), prompt: studentPrompts.final(v), schema: Final, label: n(v, "final") }),
      assess: (v) => ask({ system: s(v), prompt: studentPrompts.assess(v), schema: Assess, label: n(v, "assess") }),
      reflect: (v) => ask({ system: s(v), prompt: studentPrompts.reflect(v), schema: Reflect, label: n(v, "reflect") }),
    },
    teacher: {
      design: (count, subjects, context) => ask({ system: TEACHER_SYSTEM, prompt: designPrompt(count, subjects, context), schema: TaskDesign, label: "teacher:design" }),
      review: (by) => ask({ system: TEACHER_SYSTEM, prompt: reviewPrompt(by), schema: Review, label: "teacher:review" }),
    },
  };
}

/** What a student does if the model declines a step, so one refusal doesn't end the run. */
const DECLINED = "(The AI declined to write this step, so a default action was used.)";
function lastStudentText(v: View) {
  return [...(v.fc?.turns ?? [])].reverse().find((t) => t.role === "student")?.content ?? "I'm not sure.";
}
async function orDefault<T>(fn: () => Promise<T>, fallback: () => T, note: (e: RefusalError) => Promise<void>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof RefusalError)) throw e;
    await note(e);
    return fallback();
  }
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimResult {
  classCode: string;
  teacherKey: string;
  design: TaskDesignT;
  tasks: SimTask[];
  cycles: Record<string, SimCycle[]>;
  /** The decisions each student made, in order, keyed by nickname (for transcripts). */
  decisions: Record<string, { cycle: number; kind: string; data: unknown }[]>;
  review: ReviewT | null;
  failures: string[];
}

export async function runSimulation(deps: {
  brains: Brains;
  fetcher: Fetcher;
  base: string;
  adminCode?: string;
  className: string;
  step: StepFn;
  emit: EmitFn;
  opts: SimOptions;
}): Promise<SimResult> {
  const { brains, fetcher, base, step, emit, opts } = deps;
  const failures: string[] = [];

  // ---- 1. Teacher sets up ----
  const cls = await step("teacher:class", async () => {
    const t = await TeacherClient.createClass(fetcher, base, deps.className, deps.adminCode);
    await emit("teacher:class", "teacher", "class_created", { code: t.code });
    return { code: t.code, key: t.key };
  });
  const teacher = new TeacherClient(fetcher, base, cls.code, cls.key);

  const design = await step("teacher:design", async () => {
    const d = await brains.teacher.design(opts.tasks, opts.subjects, opts.context);
    await emit("teacher:design", "teacher", "design", { note_to_class: d.note_to_class, starting_level: d.starting_level });
    return d;
  });

  const tasks = await step("teacher:post", async () => {
    for (const [i, t] of design.tasks.entries()) {
      await teacher.createTask({
        title: fit(t.title, 1, 120),
        subject: fit(t.subject, 1, 80),
        question: fit(t.question, 5, 1000),
        criteria: t.criteria.slice(0, 6).map((c) => fit(c, 1, 300)),
        moves: t.moves.length >= 2 ? [...new Set(t.moves)] : ["clarify", "evidence"],
        ...(t.source_text.trim() ? { source_text: fit(t.source_text, 0, 8000) } : {}),
      });
      await emit(`teacher:task:${i}`, "teacher", "task_set", t);
    }
    const list = (await teacher.classView()).tasks;
    return [...list].sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
  });
  const startLevel = opts.level ?? design.starting_level;
  const nCycles = opts.cycles ?? tasks.length;

  // ---- 2. Students work, in parallel ----
  const cycles: Record<string, SimCycle[]> = {};
  const decisions: SimResult["decisions"] = {};
  // allSettled, not all: on a hand-off every student finishes the step it is in,
  // so the next instance never repeats an action that is still in flight here.
  const settled = await Promise.allSettled(
    opts.personas.map(async (key, idx) => {
      const persona = PERSONAS[key];
      const nick = persona.nickname;
      cycles[nick] = [];
      decisions[nick] = [];
      const rand = mulberry32((opts.seed ?? 7) * 101 + idx);
      const api = new StudentClient(fetcher, base, cls.code, nick);
      try {
        const token = await step(`${nick}:join`, async () => {
          await api.join();
          const sid = (await teacher.classView()).students.find((s) => s.nickname.toLowerCase() === nick.toLowerCase())?.id;
          if (sid && startLevel) await teacher.setStudentLevel(sid, startLevel);
          await emit(`${nick}:join`, nick, "joined", { label: persona.label, level: startLevel });
          return api.getToken();
        });
        api.setToken(token);
        const memory: string[] = [];
        for (let i = 0; i < nCycles; i++) {
          const task = tasks[i % tasks.length];
          const fc = await runCycle({ api, persona, brains, task, memory, rand, step, emit, cycleNo: i + 1, record: (kind, data) => decisions[nick].push({ cycle: i + 1, kind, data }) });
          cycles[nick].push(fc);
          memory.push(`Session ${i + 1} ("${task.title}"): put it down to ${fc.cycle.attribution}, satisfaction ${fc.cycle.satisfaction}/5.`);
        }
      } catch (e) {
        if (e instanceof HandoffError) throw e;
        const m = `${nick} stopped: ${(e as Error).message}`;
        failures.push(m);
        await step(`${nick}:failed`, async () => {
          await emit(`${nick}:failed`, nick, "error", { message: (e as Error).message });
          return null;
        });
      }
    }),
  );
  for (const r of settled) if (r.status === "rejected") throw r.reason;

  // ---- 3. Teacher reviews ----
  let review: ReviewT | null = null;
  if (Object.values(cycles).some((c) => c.length)) {
    review = await step("teacher:review", async () => {
      const fresh: Record<string, SimCycle[]> = {};
      for (const [nick, cs] of Object.entries(cycles)) fresh[nick] = await Promise.all(cs.map((c) => teacher.cycle(c.cycle.id)));
      const r = await brains.teacher.review(fresh);
      await emit("teacher:review", "teacher", "review", r);
      return r;
    });
  }
  return { classCode: cls.code, teacherKey: cls.key, design, tasks, cycles, decisions, review, failures };
}

async function runCycle(a: {
  api: StudentClient;
  persona: Persona;
  brains: Brains;
  task: SimTask;
  memory: string[];
  rand: () => number;
  step: StepFn;
  emit: EmitFn;
  cycleNo: number;
  record: (kind: string, data: unknown) => void;
}): Promise<SimCycle> {
  const { api, persona, brains, task, rand, step, emit, cycleNo, record } = a;
  const nick = persona.nickname;
  const b = brains.student;
  let n = 0;
  const name = (what: string) => `${nick}:c${cycleNo}:${String(++n).padStart(3, "0")}:${what}`;
  const declined = (key: string) => (e: RefusalError) => emit(`${key}:declined`, nick, "declined", { message: e.message });

  // Forethought
  const start = await step(name("start"), async () => {
    const me = await api.me();
    const { id } = await api.startCycle(task.id);
    const fc = await api.get(id);
    await emit(`${nick}:c${cycleNo}:start`, nick, "cycle_started", { cycle: cycleNo, task: task.title, subject: task.subject, question: task.question, level: fc.cycle.level, prev_strategy: me.last_strategy });
    return { id, last: me.last_strategy };
  });
  const id = start.id;
  const v: View = { persona, task, lastStrategy: start.last, memory: [...a.memory], frustration: [], stuckOnMove: 0 };

  // Each act step returns the app's state after the action plus the new app turns.
  const act = async (label: string, decide: (k: string) => Promise<{ kind: string; data: unknown }>, apply: (d: any, k: string) => Promise<SimCycle | void>) => {
    const k = name(label);
    const r = await step(k, async () => {
      const before = v.fc?.turns.length ?? 0;
      const d = await decide(k);
      await emit(`${k}:do`, nick, d.kind, d.data);
      const out = await apply(d.data, k);
      const fc = out && "cycle" in out ? out : await api.get(id);
      const newTurns: SimTurn[] = fc.turns.slice(before).filter((t) => t.role !== "student");
      if (newTurns.length) await emit(`${k}:app`, nick, "app_turns", { turns: newTurns });
      return { d, fc };
    });
    record(r.d.kind, r.d.data);
    v.fc = r.fc;
    return r.d.data as any;
  };

  // Show the opening card(s) as they appear after planning.
  const plan: ForethoughtT = await act(
    "forethought",
    async (k) => ({
      kind: "plan",
      data: await orDefault(
        () => b.forethought(v),
        () => ({ thought: DECLINED, restated_task: task.question, goal: "Answer the question", goal_type: "completion", planned_moves: task.moves, strategy_plan: "", confidence_pre: 3, interest_pre: 3, predicted_criteria: 1 }) as ForethoughtT,
        declined(k),
      ),
    }),
    async (p: ForethoughtT) => {
      const planned = p.planned_moves.filter((m) => task.moves.includes(m));
      await api.forethought(id, {
        restated_task: fit(p.restated_task, 5, 1000, "the question"),
        goal: fit(p.goal, 3, 500, "finish"),
        goal_type: p.goal_type,
        planned_moves: planned.length ? [...new Set(planned)] : task.moves,
        strategy_plan: fit(p.strategy_plan, 0, 500, ""),
        confidence_pre: p.confidence_pre,
        interest_pre: p.interest_pre,
        predicted_criteria: Math.min(p.predicted_criteria, 10),
      });
    },
  );
  void plan;

  // Performance
  let responses = 0;
  let lastMove = v.fc!.cycle.current_move;
  let guard = 0;
  while (v.fc!.cycle.current_move !== "final" && v.fc!.cycle.status === "performance" && guard++ < 60) {
    const move = v.fc!.cycle.current_move!;
    if (move !== lastMove) {
      v.stuckOnMove = 0;
      lastMove = move;
    }
    if (move === "choose") {
      const options = (v.fc!.turns.at(-1)?.meta.options ?? v.fc!.cycle.planned_moves.filter((m) => !v.fc!.cycle.done_moves.includes(m))) as string[];
      await act(
        "choose",
        async (k) => {
          const ch = await orDefault(() => b.choose(v, options), () => ({ thought: DECLINED, move: options[0] }), declined(k));
          return { kind: "choose", data: { ...ch, move: options.includes(ch.move) ? ch.move : options[0] } };
        },
        (d) => api.choose(id, d.move),
      );
      continue;
    }
    // A real student wouldn't answer the same move forever: the harness moves them on.
    if (move !== "initial" && v.stuckOnMove >= persona.knobs.maxAttemptsPerMove) {
      await act("auto-skip", async () => ({ kind: "auto_skip", data: { move, reason: `still not accepted after ${v.stuckOnMove} tries` } }), () => api.skip(id));
      continue;
    }
    v.wobble = rand() < persona.knobs.wobble ? WOBBLES[Math.floor(rand() * WOBBLES.length)] : undefined;
    const doneBefore = v.fc!.cycle.done_moves.length;
    const s: StepT & { move: string; wobble?: string } = await act(
      `turn-${move}`,
      async (k) => {
        const d = await orDefault(
          () => b.step(v),
          () => ({ thought: DECLINED, action: move === "initial" ? "respond" : "skip", text: move === "initial" ? "I'm not sure yet." : "", frustration: 5 }) as StepT,
          declined(k),
        );
        const action = move === "initial" ? "respond" : d.action;
        return { kind: action === "respond" ? "answer" : action, data: { ...d, action, move, wobble: v.wobble } };
      },
      async (d) => {
        if (d.action === "respond") return api.respond(id, fit(d.text, 1, 3000, "idk"));
        if (d.action === "hint") return api.hint(id);
        if (d.action === "skip") return api.skip(id);
        // give up: skip every remaining move
        let fc = await api.get(id);
        for (let i = 0; i < 12 && fc.cycle.current_move !== "final"; i++) {
          if (fc.cycle.current_move === "choose") fc = await api.choose(id, (fc.turns.at(-1)?.meta.options ?? [])[0] as string);
          if (fc.cycle.current_move !== "final") fc = await api.skip(id);
        }
        return fc;
      },
    );
    v.frustration.push(s.frustration);
    if (s.action === "respond") {
      responses++;
      const advanced = v.fc!.cycle.current_move !== move || v.fc!.cycle.done_moves.length > doneBefore;
      v.stuckOnMove = advanced ? 0 : v.stuckOnMove + 1;
      if (responses % 3 === 0) {
        await act(
          "checkin",
          async (k) => ({ kind: "checkin", data: await orDefault(() => b.checkin(v), () => ({ on_track: 2, effort: 3, feeling: "ok", need_help: false }) as CheckinT, declined(k)) }),
          async (c) => {
            await api.checkin(id, c);
          },
        );
      }
    }
  }

  // Self-reflection
  await act(
    "final",
    async (k) => ({ kind: "final", data: await orDefault(() => b.final(v), () => ({ thought: DECLINED, final_answer: lastStudentText(v) }), declined(k)) }),
    async (f: FinalT) => {
      await api.final(id, fit(f.final_answer, 10, 4000, "(that's it)"));
    },
  );
  await act(
    "assess",
    async (k) => {
      const as = await orDefault(
        () => b.assess(v),
        () => ({ thought: DECLINED, self_assessment: task.criteria.map((criterion) => ({ criterion, rating: "partly" as const, evidence: "-" })), confidence_post: 3 }),
        declined(k),
      );
      const sa = task.criteria.map((criterion, i) => {
        const m = as.self_assessment.find((x) => x.criterion === criterion) ?? as.self_assessment[i];
        return { criterion, rating: m?.rating ?? "not_yet", evidence: fit(m?.evidence, 1, 1000, "-") };
      });
      return { kind: "assess", data: { ...as, self_assessment: sa } };
    },
    async (d, k) => {
      const fc = await api.assess(id, { self_assessment: d.self_assessment, confidence_post: d.confidence_post });
      await emit(`${k}:coach`, nick, "coach_view", {
        ai_assessment: fc.cycle.ai_assessment,
        predicted: fc.cycle.predicted_criteria,
        self_met: fc.cycle.self_met,
        ai_clear: fc.cycle.ai_clear,
        criteria: task.criteria.length,
      });
      return fc;
    },
  );
  await act(
    "reflect",
    async (k) => ({
      kind: "reflect",
      data: await orDefault(
        () => b.reflect(v),
        () => ({ thought: DECLINED, attribution: "strategy", attribution_note: "", satisfaction: 3, next_strategy: "Try one move more carefully next time" }) as ReflectT,
        declined(k),
      ),
    }),
    async (r: ReflectT, k) => {
      const fc = await api.reflect(id, {
        attribution: r.attribution,
        attribution_note: fit(r.attribution_note, 0, 1000, ""),
        satisfaction: r.satisfaction,
        next_strategy: fit(r.next_strategy, 5, 500, "dunno"),
      });
      await emit(`${k}:done`, nick, "cycle_done", {
        cycle: cycleNo,
        level_change: fc.level_change ?? null,
        confidence: [fc.cycle.confidence_pre, fc.cycle.confidence_post],
        skipped: fc.cycle.skipped_moves,
        done: fc.cycle.done_moves,
        hints: fc.hints.length,
      });
      return fc;
    },
  );
  return v.fc!;
}
