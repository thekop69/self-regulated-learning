// A simulated student. The harness walks the app's SRL cycle in order
// (forethought -> performance -> self-reflection) and asks the persona's
// "brain" what a student like them would type or click at each step.
import { z } from "zod";
import { ask, type Turn } from "./llm.ts";
import { MOVE_KEYS, StudentApi, type FullCycle, type MoveKey, type Task } from "./api.ts";
import { WOBBLES, type Persona } from "./personas.ts";

// ---- What the student decides at each step (these mirror the API bodies) ----

export const Forethought = z.object({
  inner_thought: z.string().describe("What you are privately thinking as you plan (1-2 sentences, in character)."),
  restated_task: z.string().describe("The task in your own words."),
  goal: z.string(),
  goal_type: z.enum(["mastery", "performance", "completion"]),
  planned_moves: z.array(z.enum(MOVE_KEYS as [MoveKey, ...MoveKey[]])).describe("Order you want to do the allowed moves in."),
  strategy_plan: z.string().describe("How you plan to tackle it (can be short)."),
  confidence_pre: z.number().int().min(1).max(5),
  interest_pre: z.number().int().min(1).max(5),
  predicted_criteria: z.number().int().min(0).max(6),
});

export const Step = z.object({
  inner_thought: z.string().describe("What you privately think about where you are right now (1-2 sentences, in character)."),
  action: z.enum(["respond", "hint", "skip", "give_up"]).describe(
    "respond = type an answer; hint = press the hint button; skip = move on from this move; give_up = stop doing thinking moves and go straight to the final answer.",
  ),
  text: z.string().describe("If action is respond, exactly what you type into the box. Otherwise empty."),
  frustration: z.number().int().min(0).max(10),
});

export const Checkin = z.object({
  on_track: z.number().int().min(1).max(3),
  effort: z.number().int().min(1).max(5),
  feeling: z.enum(["confident", "curious", "ok", "confused", "frustrated", "bored"]),
  need_help: z.boolean(),
});

export const Choose = z.object({ inner_thought: z.string(), move: z.string() });

export const Final = z.object({ inner_thought: z.string(), final_answer: z.string() });

export const Assess = z.object({
  inner_thought: z.string(),
  self_assessment: z.array(z.object({ criterion: z.string(), rating: z.enum(["met", "partly", "not_yet"]), evidence: z.string() })),
  confidence_post: z.number().int().min(1).max(5),
});

export const Reflect = z.object({
  inner_thought: z.string(),
  attribution: z.enum(["strategy", "effort", "knowledge", "ability", "task", "luck"]),
  attribution_note: z.string(),
  satisfaction: z.number().int().min(1).max(5),
  next_strategy: z.string(),
});

export type ForethoughtT = z.infer<typeof Forethought>;
export type StepT = z.infer<typeof Step>;
export type CheckinT = z.infer<typeof Checkin>;
export type ChooseT = z.infer<typeof Choose>;
export type FinalT = z.infer<typeof Final>;
export type AssessT = z.infer<typeof Assess>;
export type ReflectT = z.infer<typeof Reflect>;

/** Everything the student can see on screen, plus their own memory. */
export interface View {
  persona: Persona;
  task: Task;
  lastStrategy: string | null;
  memory: string[]; // short notes the student keeps from earlier sessions
  fc?: FullCycle;
  innerLog: string[];
  stuckOnMove: number;
  wobble?: string;
}

export interface StudentBrain {
  forethought(v: View): Promise<ForethoughtT>;
  step(v: View): Promise<StepT>;
  checkin(v: View): Promise<CheckinT>;
  choose(v: View, options: string[]): Promise<ChooseT>;
  final(v: View): Promise<FinalT>;
  assess(v: View): Promise<AssessT>;
  reflect(v: View): Promise<ReflectT>;
}

// ---- LLM brain ----

const RULES = `You are role-playing a student using a thinking-coach web app, for a research simulation that tests whether the app supports self-regulated learning for different kinds of learners. Stay fully in character: write exactly what this student would type, with their vocabulary, length, effort and mood. Do not be more capable, more polite or more persistent than the character. Never mention that you are an AI or a simulation.

The app's cycle: plan (forethought), then think (answer the question, then work through "thinking moves" with a coach who asks questions but never gives answers; you can press a hint button, skip a move, or give up on the moves), then reflect (final answer, self-assess against the teacher's criteria, say what caused the result, plan for next time).`;

function renderScreen(v: View): string {
  const t = v.task;
  const lines = [
    `TASK (${t.subject}): ${t.title}`,
    `Question: ${t.question}`,
    t.source_text ? `Source text:\n${t.source_text}` : "",
    `Success criteria:\n${t.criteria.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}`,
    `Thinking moves the teacher picked: ${t.moves.join(", ")}`,
  ];
  if (v.memory.length) lines.push(`What you remember from earlier sessions:\n${v.memory.map((m) => `  - ${m}`).join("\n")}`);
  if (v.lastStrategy) lines.push(`The app shows your "next time I will..." from last session: "${v.lastStrategy}"`);
  if (v.fc) {
    const c = v.fc.cycle;
    lines.push(`Your plan: goal "${c.goal}"; moves in order ${c.planned_moves.join(", ")}; support level ${c.level}/4.`);
    lines.push("CONVERSATION SO FAR:");
    for (const turn of v.fc.turns) {
      const who = turn.role === "student" ? "YOU" : turn.role === "coach" ? "COACH" : "APP CARD";
      let s = `[${turn.move ?? "-"}] ${who}: ${turn.content}`;
      if (turn.meta?.example) s += `\n    (worked example on another topic) "${turn.meta.example.claim}" -> "${turn.meta.example.answer}"`;
      if (turn.meta?.why) s += `\n    (why it matters) ${turn.meta.why}`;
      lines.push(s);
    }
    if (Object.keys(v.fc.map).length) lines.push(`YOUR MAP (your own words saved so far): ${JSON.stringify(v.fc.map)}`);
    lines.push(`Current step: ${c.current_move}. Moves done: ${c.done_moves.join(", ") || "none"}. Skipped: ${c.skipped_moves.join(", ") || "none"}.`);
  }
  if (v.innerLog.length) lines.push(`Your private thoughts so far this session:\n${v.innerLog.slice(-8).map((m) => `  - ${m}`).join("\n")}`);
  return lines.filter(Boolean).join("\n\n");
}

function sys(p: Persona) {
  return `${RULES}\n\nYOUR CHARACTER\n${p.profile}`;
}

function msg(v: View, instruction: string): Turn[] {
  return [{ role: "user", content: `${renderScreen(v)}\n\n---\n${instruction}` }];
}

export const llmBrain: StudentBrain = {
  forethought: (v) =>
    ask({
      system: sys(v.persona),
      schema: Forethought,
      messages: msg(v, "You are on the PLAN screen. Fill it in as this student would. planned_moves must only use the teacher's moves."),
    }),
  step: (v) =>
    ask({
      system: sys(v.persona),
      schema: Step,
      messages: msg(
        v,
        `You are on the THINK screen. It's your turn. You have replied ${v.stuckOnMove} time(s) on this step without the coach accepting it.${v.wobble ? ` Right now: ${v.wobble}` : ""}\nDecide what you do next, as this student really would.${v.fc?.cycle.current_move === "initial" ? " This is your first answer to the question, so you must respond." : ""}`,
      ),
    }),
  checkin: (v) =>
    ask({ system: sys(v.persona), schema: Checkin, messages: msg(v, "The app pops up a quick check-in: Am I on track for my goal (1-3)? Effort (1-5)? How am I feeling? Do I need help? Answer as this student.") }),
  choose: (v, options) =>
    ask({ system: sys(v.persona), schema: Choose, messages: msg(v, `The app asks you to choose your next thinking move from: ${options.join(", ")}. Pick one (use the exact key).`) }),
  final: (v) => ask({ system: sys(v.persona), schema: Final, messages: msg(v, "You are now asked for your FINAL ANSWER, in your own words. Write what this student would write (at least a sentence).") }),
  assess: (v) =>
    ask({
      system: sys(v.persona),
      schema: Assess,
      messages: msg(
        v,
        `REFLECT screen. Your final answer was: "${(v.fc?.map.final as string) ?? ""}". Before seeing the coach's view, rate yourself on each criterion (met / partly / not_yet) with a sentence of evidence, and rate your confidence now (1-5). Use the criteria text exactly.`,
      ),
    }),
  reflect: (v) => {
    const ai = v.fc?.cycle.ai_assessment;
    const c = v.fc?.cycle;
    return ask({
      system: sys(v.persona),
      schema: Reflect,
      messages: msg(
        v,
        `The app now shows you the coach's view next to yours:\n${JSON.stringify(ai, null, 1)}\nYou predicted ${c?.predicted_criteria} criteria; you judged ${c?.self_met} met; the coach saw ${c?.ai_clear} clearly.\nNow: what mainly caused how this went (strategy/effort/knowledge/ability/task/luck)? How satisfied are you (1-5)? What ONE thing will you do next time? Answer as this student.`,
      ),
    });
  },
};

// ---- Harness: one full SRL cycle through the real API ----

/** Fit model text to the app's field limits (the app rejects the whole request otherwise). */
export function fit(text: string | undefined, min: number, max: number, pad = "(no more to say)"): string {
  let t = (text ?? "").trim();
  if (t.length < min) t = (t ? `${t} ${pad}` : pad).padEnd(min, ".");
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

export interface CycleLog {
  persona: string;
  taskTitle: string;
  cycleId: string;
  events: { step: string; data: unknown }[];
  final?: FullCycle;
}

export async function runCycle(opts: {
  api: StudentApi;
  persona: Persona;
  brain: StudentBrain;
  task: Task;
  memory: string[];
  rand: () => number;
  log?: (s: string) => void;
}): Promise<CycleLog> {
  const { api, persona, brain, task, rand } = opts;
  const say = opts.log ?? (() => {});
  const me = await api.me();
  const { id } = await api.startCycle(task.id);
  const out: CycleLog = { persona: persona.key, taskTitle: task.title, cycleId: id, events: [] };
  const record = (step: string, data: unknown) => out.events.push({ step, data });
  const v: View = { persona, task, lastStrategy: me.last_strategy, memory: opts.memory, innerLog: [], stuckOnMove: 0 };

  // Forethought
  const plan = await brain.forethought(v);
  const planned = plan.planned_moves.filter((m) => task.moves.includes(m));
  await api.forethought(id, {
    restated_task: fit(plan.restated_task, 5, 1000, "the question"),
    goal: fit(plan.goal, 3, 500, "finish"),
    goal_type: plan.goal_type,
    planned_moves: planned.length ? planned : task.moves,
    strategy_plan: fit(plan.strategy_plan, 0, 500, ""),
    confidence_pre: plan.confidence_pre,
    interest_pre: plan.interest_pre,
    predicted_criteria: Math.min(plan.predicted_criteria, 10),
  });
  v.innerLog.push(plan.inner_thought);
  record("forethought", plan);
  say(`  plan: conf ${plan.confidence_pre}, ${plan.goal_type}, predicts ${plan.predicted_criteria}`);

  // Performance
  v.fc = await api.get(id);
  let responses = 0;
  let lastMove = v.fc.cycle.current_move;
  let safety = 0;
  while (v.fc.cycle.current_move !== "final" && safety++ < 60) {
    const move = v.fc.cycle.current_move!;
    if (move !== lastMove) {
      v.stuckOnMove = 0;
      lastMove = move;
    }
    if (move === "choose") {
      const options = (v.fc.turns.at(-1)?.meta.options ?? v.fc.cycle.planned_moves.filter((m) => !v.fc!.cycle.done_moves.includes(m))) as string[];
      const ch = await brain.choose(v, options);
      const pick = options.includes(ch.move) ? ch.move : options[0];
      v.innerLog.push(ch.inner_thought);
      record("choose", { ...ch, move: pick });
      v.fc = await api.choose(id, pick);
      continue;
    }
    // Harness limit: a real student would not keep answering the same move forever.
    if (move !== "initial" && v.stuckOnMove >= persona.knobs.maxAttemptsPerMove) {
      record("auto_skip", { move, reason: `stuck after ${v.stuckOnMove} tries` });
      v.fc = await api.skip(id);
      continue;
    }
    v.wobble = rand() < persona.knobs.wobble ? WOBBLES[Math.floor(rand() * WOBBLES.length)] : undefined;
    const s = await brain.step(v);
    v.innerLog.push(s.inner_thought);
    record("step", { move, wobble: v.wobble, ...s });
    const action = move === "initial" ? "respond" : s.action;
    if (action === "respond") {
      const before = v.fc.cycle.done_moves.length;
      v.fc = await api.respond(id, fit(s.text, 1, 3000, "idk"));
      responses++;
      const advanced = v.fc.cycle.current_move !== move || v.fc.cycle.done_moves.length > before;
      v.stuckOnMove = advanced ? 0 : v.stuckOnMove + 1;
      say(`  [${move}] ${advanced ? "✓" : "…"} ${s.text.slice(0, 70).replace(/\n/g, " ")}`);
      if (responses % 3 === 0) {
        const ci = await brain.checkin(v);
        await api.checkin(id, ci);
        record("checkin", ci);
      }
    } else if (action === "hint") {
      v.fc = await api.hint(id);
      say(`  [${move}] hint`);
    } else if (action === "skip") {
      v.fc = await api.skip(id);
      say(`  [${move}] skip`);
    } else {
      say(`  [${move}] GIVES UP on the remaining moves`);
      record("give_up", { move });
      while (v.fc.cycle.current_move !== "final") {
        if (v.fc.cycle.current_move === "choose") {
          const opts = v.fc.turns.at(-1)?.meta.options ?? [];
          v.fc = await api.choose(id, opts[0]);
        }
        v.fc = await api.skip(id);
      }
    }
  }

  // Self-reflection
  const fin = await brain.final(v);
  const answer = fit(fin.final_answer, 10, 4000, "(that's it)");
  await api.final(id, answer);
  v.innerLog.push(fin.inner_thought);
  record("final", fin);
  v.fc = await api.get(id);

  const as = await brain.assess(v);
  const crits = task.criteria;
  const sa = crits.map((criterion, i) => {
    const m = as.self_assessment.find((x) => x.criterion === criterion) ?? as.self_assessment[i];
    return { criterion, rating: m?.rating ?? "not_yet", evidence: fit(m?.evidence, 1, 1000, "-") };
  });
  v.fc = await api.assess(id, { self_assessment: sa, confidence_post: as.confidence_post });
  v.innerLog.push(as.inner_thought);
  record("assess", as);

  const rf = await brain.reflect(v);
  const done = await api.reflect(id, {
    attribution: rf.attribution,
    attribution_note: fit(rf.attribution_note, 0, 1000, ""),
    satisfaction: rf.satisfaction,
    next_strategy: fit(rf.next_strategy, 5, 500, "dunno"),
  });
  record("reflect", rf);
  say(`  reflect: ${rf.attribution}, satisfaction ${rf.satisfaction}, next: ${rf.next_strategy.slice(0, 60)}`);
  out.final = await api.get(id);
  out.final.level_change = (done as FullCycle).level_change;
  return out;
}
