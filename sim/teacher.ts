// The simulated teacher. Two jobs:
//  1. When the app is live: create a class, design tasks (any subject) and post them.
//  2. After the students have worked: read the dashboard data like a teacher would,
//     write a review of each student's self-regulation and set their next support level.
import { z } from "zod";
import { ask } from "./llm.ts";
import { MOVE_KEYS, type FullCycle, type MoveKey } from "./api.ts";

const TEACHER = `You are an experienced teacher who uses self-regulated learning (SRL) in class: Zimmerman's cycle (forethought, performance, self-reflection), Pintrich's areas (cognition, motivation, behaviour, context), and fading support (observation, emulation, self-control, self-regulation). You use a thinking-coach app where you set open questions in any subject and students work through "thinking moves" with an AI coach that asks questions but never gives answers.

The thinking moves you can assign (pick at least 2, usually 3-4, that fit the question): clarify (define the key term contestably), assumptions (the one thing that must be true), evidence (a case, a counter-case and the mechanism), perspectives (a reasonable person who disagrees and the value they protect), implications (push the reasoning all the way), refine (concede and restate narrower), meta (what makes the question hard).`;

export const TaskDesign = z.object({
  tasks: z.array(
    z.object({
      title: z.string(),
      subject: z.string(),
      question: z.string().describe("An open question or claim with real room to reason, answerable without research by a 16-18 year old."),
      criteria: z.array(z.string()).describe("3-4 success criteria about the quality of reasoning, written so a student can self-assess against them."),
      source_text: z.string().describe("Optional short stimulus (under 120 words), or empty string."),
      moves: z.array(z.enum(MOVE_KEYS as [MoveKey, ...MoveKey[]])),
      rationale: z.string().describe("Why this question and these moves suit SRL practice (1-2 sentences)."),
    }),
  ),
  starting_level: z.number().int().min(1).max(4).describe("Support level to start new students on."),
  note_to_class: z.string().describe("What you'd say to the class when setting the work (2-3 sentences)."),
});
export type TaskDesignT = z.infer<typeof TaskDesign>;

export async function designTasks(opts: { count: number; subjects?: string[]; context?: string }): Promise<TaskDesignT> {
  const subj = opts.subjects?.length ? `Use these subjects: ${opts.subjects.join(", ")}.` : "Choose varied subjects (for example a humanities, a science and a social or ethical question).";
  return ask({
    system: TEACHER,
    schema: TaskDesign,
    messages: [
      {
        role: "user",
        content: `Your class has just been set up in the app. Design ${opts.count} task(s) for this week. ${subj} ${opts.context ?? "Students are 16-18 years old in Singapore (pre-university)."}\nMake each question genuinely contestable, so a first answer can be improved by the moves. Criteria must describe reasoning quality, not recall.`,
      },
    ],
  });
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

export function summariseCycle(fc: FullCycle) {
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
    calibration_pred_self: c.calibration_pred_self,
    calibration_self_ai: c.calibration_self_ai,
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

export async function reviewClass(byStudent: Record<string, FullCycle[]>): Promise<ReviewT> {
  const data = Object.fromEntries(Object.entries(byStudent).map(([n, cs]) => [n, cs.map(summariseCycle)]));
  return ask({
    system: TEACHER,
    schema: Review,
    messages: [
      {
        role: "user",
        content: `Here is the dashboard data for your students' sessions, oldest first. Review each student's self-regulation as an SRL-informed teacher would: look at calibration, goal type, help-seeking, persistence (skips, gives up), attributions and whether last session's "next time" plan shaped this one. Then recommend each student's support level for next time.\n\n${JSON.stringify(data, null, 1)}`,
      },
    ],
  });
}
