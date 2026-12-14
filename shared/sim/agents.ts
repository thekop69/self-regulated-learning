// What the simulated teacher and students decide, and the prompts that drive them.
// The model is injected (`Ask`), so this file has no network code of its own.
import { z } from "zod";
import { MOVE_KEYS, type MoveKey, type SimCycle, type SimTask } from "./client";
import type { Persona } from "./personas";

export type Ask = <S extends z.ZodType>(opts: { system: string; prompt: string; schema: S; label: string }) => Promise<z.infer<S>>;

const moveEnum = z.enum(MOVE_KEYS as [MoveKey, ...MoveKey[]]);
const thought = z
  .string()
  .describe("One short line of the character's inner monologue at this moment, in their voice. A narrative device so researchers can follow the student's mood and motives.");

// ---- Student decisions (mirror the app's request bodies) ----

export const Forethought = z.object({
  thought,
  restated_task: z.string().describe("The task in your own words."),
  goal: z.string(),
  goal_type: z.enum(["mastery", "performance", "completion"]),
  planned_moves: z.array(moveEnum).describe("Order you want to do the allowed moves in."),
  strategy_plan: z.string().describe("How you plan to tackle it (can be short)."),
  confidence_pre: z.number().int().min(1).max(5),
  interest_pre: z.number().int().min(1).max(5),
  predicted_criteria: z.number().int().min(0).max(6),
});
export const Step = z.object({
  thought,
  action: z
    .enum(["respond", "hint", "skip", "give_up"])
    .describe("respond = type an answer; hint = press the hint button; skip = move on from this move; give_up = stop the Socratic questions and go straight to the final answer."),
  text: z.string().describe("If action is respond, exactly what you type into the box. Otherwise empty."),
  frustration: z.number().int().min(0).max(10),
});
export const Checkin = z.object({
  on_track: z.number().int().min(1).max(3),
  effort: z.number().int().min(1).max(5),
  feeling: z.enum(["confident", "curious", "ok", "confused", "frustrated", "bored"]),
  need_help: z.boolean(),
});
export const Choose = z.object({ thought, move: z.string() });
export const Final = z.object({ thought, final_answer: z.string() });
export const Assess = z.object({
  thought,
  self_assessment: z.array(z.object({ criterion: z.string(), rating: z.enum(["met", "partly", "not_yet"]), evidence: z.string() })),
  confidence_post: z.number().int().min(1).max(5),
});
export const Reflect = z.object({
  thought,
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

export interface View {
  persona: Persona;
  task: SimTask;
  lastStrategy: string | null;
  memory: string[];
  fc?: SimCycle;
  /** Frustration 0-10 after each action this session (carried forward instead of past thoughts). */
  frustration: number[];
  stuckOnMove: number;
  wobble?: string;
}

const RULES = `You are writing the next action of a fictional student character in an education research simulation. Researchers use it to test whether a thinking-coach app supports self-regulated learning for different kinds of learners. Write exactly what this character would type or choose, with their vocabulary, length, effort and mood. Do not make them more capable, polite or persistent than described.

The app's cycle: plan (forethought), then think (answer the question, then work through Socratic questions (clarification, assumptions, reasons and evidence, viewpoints, implications, questions about the question) with a coach who asks questions but never gives answers; the student can press a hint button, skip a question, or give up on the questions), then reflect (final answer, self-assess against the teacher's criteria, say what caused the result, plan for next time).`;

export function studentSystem(p: Persona) {
  return `${RULES}\n\nTHE CHARACTER\n${p.profile}`;
}

export function screen(v: View): string {
  const t = v.task;
  const lines = [
    `TASK (${t.subject}): ${t.title}`,
    `Question: ${t.question}`,
    t.source_text ? `Source text:\n${t.source_text}` : "",
    `Success criteria:\n${t.criteria.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}`,
    `Thinking moves the teacher picked: ${t.moves.join(", ")}`,
  ];
  if (v.memory.length) lines.push(`What the character remembers from earlier sessions:\n${v.memory.map((m) => `  - ${m}`).join("\n")}`);
  if (v.lastStrategy) lines.push(`The app shows their "next time I will..." from last session: "${v.lastStrategy}"`);
  if (v.fc) {
    const c = v.fc.cycle;
    lines.push(`Their plan: goal "${c.goal}"; moves in order ${c.planned_moves.join(", ")}; support level ${c.level}/4.`);
    lines.push("CONVERSATION SO FAR:");
    for (const turn of v.fc.turns) {
      const who = turn.role === "student" ? "STUDENT" : turn.role === "coach" ? "COACH" : "APP CARD";
      let s = `[${turn.move ?? "-"}] ${who}: ${turn.content}`;
      if (turn.meta?.example) s += `\n    (worked example on another topic) "${turn.meta.example.claim}" -> "${turn.meta.example.answer}"`;
      if (turn.meta?.why) s += `\n    (why it matters) ${turn.meta.why}`;
      lines.push(s);
    }
    if (Object.keys(v.fc.map).length) lines.push(`THEIR MAP (own words saved so far): ${JSON.stringify(v.fc.map)}`);
    lines.push(`Current step: ${c.current_move}. Moves done: ${c.done_moves.join(", ") || "none"}. Skipped: ${c.skipped_moves.join(", ") || "none"}.`);
  }
  if (v.frustration.length) lines.push(`The character's frustration so far this session (0-10, oldest first): ${v.frustration.slice(-8).join(", ")}`);
  return lines.filter(Boolean).join("\n\n");
}

const P = (v: View, instruction: string) => `${screen(v)}\n\n---\n${instruction}`;

export const studentPrompts = {
  forethought: (v: View) => P(v, "The character is on the PLAN screen. Fill it in as they would. planned_moves must only use the teacher's moves."),
  step: (v: View) =>
    P(
      v,
      `The character is on the THINK screen and it's their turn. They have replied ${v.stuckOnMove} time(s) on this step without the coach accepting it.${v.wobble ? ` Right now: ${v.wobble}` : ""}\nDecide what they do next.${v.fc?.cycle.current_move === "initial" ? " This is their first answer to the question, so they must respond." : ""}`,
    ),
  checkin: (v: View) => P(v, "The app pops up a quick check-in: On track for my goal (1-3)? Effort (1-5)? How am I feeling? Do I need help? Answer as the character."),
  choose: (v: View, options: string[]) => P(v, `The app asks the character to choose their next Socratic question from: ${options.join(", ")}. Pick one (use the exact key).`),
  final: (v: View) => P(v, "The app now asks for the character's FINAL ANSWER in their own words, building on their map. Write what they would write (at least one sentence)."),
  assess: (v: View) =>
    P(
      v,
      `REFLECT screen. Their final answer: "${v.fc?.map.final ?? ""}". Before seeing the coach's view, the character rates themself on each criterion (met / partly / not_yet) with a sentence of evidence, and rates their confidence now (1-5). Use the criteria text exactly.`,
    ),
  reflect: (v: View) => {
    const c = v.fc?.cycle;
    return P(
      v,
      `The app now shows the coach's view next to theirs:\n${JSON.stringify(c?.ai_assessment, null, 1)}\nThey predicted ${c?.predicted_criteria} criteria; judged ${c?.self_met} met; the coach saw ${c?.ai_clear} clearly.\nWhat does the character say mainly caused how it went (strategy/effort/knowledge/ability/task/luck)? How satisfied are they (1-5)? What ONE thing will they do next time?`,
    );
  },
};

// ---- Teacher ----

export const TEACHER_SYSTEM = `You are an experienced teacher who uses self-regulated learning (SRL) in class: Zimmerman's cycle (forethought, performance, self-reflection), Pintrich's areas (cognition, motivation, behaviour, context), and fading support (observation, emulation, self-control, self-regulation). You teach A-Level General Paper (GP) in a Singapore junior college. You use a Socratic coaching app where you set an Application Question (AQ) on a short comprehension passage, and students work through Socratic questions with an AI coach that asks questions but never gives answers, the way you would in a Socratic Seminar.

The six Socratic question types you can assign (pick at least 2, usually 3-6, that fit the AQ): clarify (clarification: "Why do you say that?"), assumptions (probing assumptions: "What could we assume instead?"), evidence (reasons and evidence: "What would be an example?"), perspectives (viewpoints and perspectives: "What would be an alternative?"), implications (implications and consequences: "What generalisations can we make?"), meta (questions about the question: "What was the point of this question?").`;

export const TaskDesign = z.object({
  tasks: z.array(
    z.object({
      title: z.string(),
      subject: z.string(),
      question: z.string().describe("A GP Application Question on the passage: ask how far the student agrees with the author's view and how far it applies to their society."),
      criteria: z.array(z.string()).describe("3-4 success criteria about the quality of reasoning, written so a student can self-assess against them."),
      source_text: z.string().describe("A short comprehension passage (80-150 words) stating an author's contestable view on a GP issue."),
      moves: z.array(moveEnum),
      rationale: z.string().describe("Why this question and these moves suit SRL practice (1-2 sentences)."),
    }),
  ),
  starting_level: z.number().int().min(1).max(4).describe("Support level to start new students on."),
  note_to_class: z.string().describe("What you'd say to the class when setting the work (2-3 sentences)."),
});
export type TaskDesignT = z.infer<typeof TaskDesign>;

export function designPrompt(count: number, subjects?: string[], context?: string) {
  const subj = subjects?.length ? `Use these subjects: ${subjects.join(", ")}.` : "Use General Paper, with varied issues (for example society, science and technology, the arts, politics or the environment).";
  return `Your class has just been set up in the app. Design ${count} task(s) for this week. ${subj} ${context ?? "Students are 16-18 years old in Singapore (pre-university)."}\nMake each question genuinely contestable, so a first answer can be improved by Socratic questioning. Criteria must describe reasoning quality, not recall.`;
}

export const Review = z.object({
  students: z.array(
    z.object({
      nickname: z.string(),
      srl_profile: z.string().describe("What their trace shows about forethought, monitoring, help-seeking and reflection (3-5 sentences, cite numbers)."),
      strengths: z.string(),
      concerns: z.string(),
      next_step: z.string().describe("One specific teaching action for this student."),
      recommended_level: z.number().int().min(1).max(4),
    }),
  ),
  class_summary: z.string(),
  app_feedback: z.string().describe("Where the app itself helped or failed these learners, with concrete suggestions for its designers."),
});
export type ReviewT = z.infer<typeof Review>;

export function summariseCycle(fc: SimCycle) {
  const c = fc.cycle;
  return {
    task: fc.task.title,
    level: c.level,
    goal: c.goal,
    goal_type: c.goal_type,
    confidence_pre: c.confidence_pre,
    confidence_post: c.confidence_post,
    predicted_criteria: c.predicted_criteria,
    self_met: c.self_met,
    ai_clear: c.ai_clear,
    done_moves: c.done_moves,
    skipped_moves: c.skipped_moves,
    hints: fc.hints.map((h) => `${h.move}#${h.rung}`),
    checkins: fc.checkins,
    student_turns: fc.turns.filter((t) => t.role === "student").map((t) => `[${t.move}] ${t.content}`),
    coach_notes: fc.turns.map((t) => t.meta?.teacher_note).filter(Boolean),
    map: fc.map,
    ai_assessment: c.ai_assessment,
    attribution: c.attribution,
    attribution_note: c.attribution_note,
    satisfaction: c.satisfaction,
    next_strategy: c.next_strategy,
    prev_strategy: c.prev_strategy,
  };
}

export function reviewPrompt(byStudent: Record<string, SimCycle[]>) {
  const data = Object.fromEntries(Object.entries(byStudent).map(([n, cs]) => [n, cs.map(summariseCycle)]));
  return `Here is the dashboard data for your students' sessions, oldest first. Review each student's self-regulation as an SRL-informed teacher would: look at calibration, goal type, help-seeking, persistence (skips, gives up), attributions and whether last session's "next time" plan shaped this one. Then recommend each student's support level for next time.\n\n${JSON.stringify(data, null, 1)}`;
}
