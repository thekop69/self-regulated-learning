// Offline "brains" with canned, persona-shaped behaviour and no AI calls.
// Use them (--offline) to check the plumbing against a local app in mock-coach
// mode. They are NOT the simulation: real runs use the Claude-driven brains.
import type { View, TaskDesignT, ReviewT } from "./agents";
import type { Brains } from "./engine";
import type { PersonaKey } from "./personas";
import type { SimCycle } from "./client";

type Style = { conf: number; goal: "mastery" | "performance" | "completion"; giveUpAfter: number; hintAt: number; long: boolean; attribution: "ability" | "effort" | "strategy" };
const STYLE: Record<PersonaKey, Style> = {
  defensive: { conf: 1, goal: "completion", giveUpAfter: 2, hintAt: 99, long: false, attribution: "ability" },
  average: { conf: 3, goal: "performance", giveUpAfter: 4, hintAt: 1, long: true, attribution: "effort" },
  persistent: { conf: 4, goal: "mastery", giveUpAfter: 99, hintAt: 1, long: true, attribution: "strategy" },
};

function done(v: View) {
  return v.fc?.cycle.done_moves.length ?? 0;
}

function scriptedStudent(): Brains["student"] {
  return {
    async forethought(v) {
      const key = v.persona.key, s = STYLE[key];
      return {
        thought: "(scripted)",
        restated_task: `I need to answer: ${v.task.question}`,
        goal: s.goal === "mastery" ? "Work out what I really think and why" : s.goal === "performance" ? "Meet all the criteria" : "Just finish it",
        goal_type: s.goal,
        planned_moves: v.task.moves,
        strategy_plan: v.lastStrategy ?? "",
        confidence_pre: s.conf,
        interest_pre: s.conf,
        predicted_criteria: Math.min(v.task.criteria.length, s.conf),
      };
    },
    async step(v) {
      const key = v.persona.key, s = STYLE[key];
      const move = v.fc!.cycle.current_move;
      if (move !== "initial" && done(v) >= s.giveUpAfter) return { thought: "(scripted) done with this", action: "give_up", text: "", frustration: 8 };
      if (move !== "initial" && v.stuckOnMove === s.hintAt) return { thought: "(scripted) need a nudge", action: "hint", text: "", frustration: 4 };
      const text = s.long
        ? `On ${move}: my view is that it depends on the conditions, for example in one specific case the mechanism works because people respond to incentives, but in another it fails.`
        : "idk it depends";
      return { thought: "(scripted)", action: "respond", text, frustration: key === "defensive" ? 6 : 2 };
    },
    async checkin(v) {
      const key = v.persona.key;
      return key === "defensive"
        ? { on_track: 1, effort: 2, feeling: "bored", need_help: false }
        : key === "average"
          ? { on_track: 2, effort: 3, feeling: "ok", need_help: false }
          : { on_track: 3, effort: 5, feeling: "curious", need_help: false };
    },
    async choose(_v, options) {
      return { thought: "(scripted)", move: options[0] };
    },
    async final(v) {
      const s = STYLE[v.persona.key];
      return { thought: "(scripted)", final_answer: s.long ? `Refined answer to "${v.task.question}": it holds only under specific conditions, which I tested.` : "it depends i guess" };
    },
    async assess(v) {
      const key = v.persona.key, s = STYLE[key];
      const rating = key === "defensive" ? "met" : key === "average" ? "met" : "partly";
      return { thought: "(scripted)", self_assessment: v.task.criteria.map((criterion) => ({ criterion, rating, evidence: "(scripted)" })), confidence_post: s.conf };
    },
    async reflect(v) {
      const key = v.persona.key, s = STYLE[key];
      return {
        thought: "(scripted)",
        attribution: s.attribution,
        attribution_note: "(scripted)",
        satisfaction: s.conf,
        next_strategy: key === "persistent" ? "Test my assumption before giving evidence" : key === "average" ? "Spend more time on assumptions" : "try harder",
      };
    },
  };
}

function scriptedTasks(): TaskDesignT {
  return {
    tasks: [
      {
        title: "Meritocracy and fairness",
        subject: "General Paper",
        question: "The author claims that meritocracy rewards hard work fairly. How far would you agree with this view, and to what extent does it apply to your society?",
        criteria: ["Engages with the author's view", "Applies the issue to Singapore with specific examples", "Reaches a balanced evaluation"],
        source_text: "Meritocracy promises that anyone who works hard can rise. Yet children of well-off families start with tuition, networks and time that others lack, so success often reflects where people began as much as their effort.",
        moves: ["clarify", "assumptions", "evidence"],
        rationale: "(scripted)",
      },
      {
        title: "Technology and loneliness",
        subject: "General Paper",
        question: "The author argues that social media has made people lonelier. How far is this true of your society?",
        criteria: ["Engages with the author's view", "Considers other viewpoints fairly", "Reaches a balanced evaluation"],
        source_text: "We have never been more connected, yet surveys suggest more young people feel alone. Scrolling replaces conversation, and the perfect lives online make ordinary ones feel lacking.",
        moves: ["perspectives", "implications", "meta"],
        rationale: "(scripted)",
      },
    ],
    starting_level: 2,
    note_to_class: "(scripted)",
  };
}

function scriptedReview(byStudent: Record<string, SimCycle[]>): ReviewT {
  return {
    students: Object.entries(byStudent).map(([nickname, cs]) => ({
      nickname,
      srl_profile: `(scripted) ${cs.length} sessions; skipped ${cs.flatMap((c) => c.cycle.skipped_moves).length} moves.`,
      strengths: "(scripted)",
      concerns: "(scripted)",
      next_step: "(scripted)",
      recommended_level: cs.at(-1)?.cycle.level ?? 2,
    })),
    class_summary: "(scripted review: run without --offline for a real teacher review)",
    app_feedback: "(scripted)",
  };
}

/** Canned behaviour with no AI calls, for testing against a local app in mock-coach mode. */
export function scriptedBrains(): Brains {
  return {
    student: scriptedStudent(),
    teacher: { design: async () => scriptedTasks(), review: async (by) => scriptedReview(by) },
  };
}
