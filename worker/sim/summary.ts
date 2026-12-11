import type { SimResult } from "../../shared/sim/engine";
import { PERSONAS } from "../../shared/sim/personas";

/** The compact result stored on the run: SRL indicators per student and session, plus the review. */
export function summarise(r: SimResult) {
  const nickToKey = Object.fromEntries(Object.values(PERSONAS).map((p) => [p.nickname, p.key]));
  return {
    tasks: r.tasks.map((t) => ({ title: t.title, subject: t.subject, question: t.question })),
    students: Object.entries(r.cycles).map(([nick, cs]) => ({
      nickname: nick,
      persona: nickToKey[nick],
      sessions: cs.map((fc) => {
        const c = fc.cycle;
        return {
          task: fc.task.title,
          level: c.level,
          goal_type: c.goal_type,
          confidence_pre: c.confidence_pre,
          confidence_post: c.confidence_post,
          predicted: c.predicted_criteria,
          self_met: c.self_met,
          ai_clear: c.ai_clear,
          criteria: fc.task.criteria.length,
          done: c.done_moves.length - c.skipped_moves.length,
          skipped: c.skipped_moves.length,
          hints: fc.hints.length,
          attribution: c.attribution,
          satisfaction: c.satisfaction,
          next_strategy: c.next_strategy,
        };
      }),
    })),
    review: r.review,
    failures: r.failures,
  };
}
export type SimSummary = ReturnType<typeof summarise>;
