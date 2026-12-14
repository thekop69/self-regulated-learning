// The six Socratic question types used inside the Performance phase, as the GP
// tutor uses them in Socratic Seminars ("GP Learners Transitioning to
// Higher-Order Thinking via Socratic Questioning"). Each type keeps the tutor's
// own example question in `socratic`.

export type MoveKey = "clarify" | "assumptions" | "evidence" | "perspectives" | "implications" | "meta";

export interface Move {
  key: MoveKey;
  name: string;
  /** The tutor's example question for this type, as written in the GP Socratic questioning paper. */
  socratic: string;
  /** One-line instruction shown to the student (the level-3 "name the move only" prompt). */
  instruction: string;
  /** Why the move matters: shown at level 2, and to teachers. */
  why: string;
  /** What a good answer does, given to the coach as its standard. */
  standard: string;
  /** A short worked example on a GP issue, shown at level 1 and as hint 3. */
  example: { claim: string; answer: string };
}

/** The worked examples all use the meritocracy scenario from the Socratic Questioning manual. */
const EXAMPLE_CLAIM = "Meritocracy is fair because people succeed based on hard work.";

export const MOVES: Move[] = [
  {
    key: "clarify",
    name: "Clarification",
    socratic: "Why do you say that?",
    instruction: "Why do you say that? Explain what you mean by the key word in your answer, precisely enough that someone could disagree.",
    why: "Vague words hide weak reasoning. Pinning down the word doing the most work is where precision starts.",
    standard:
      "Names the load-bearing term and explains it in the student's own words, specifically enough to be contestable, and says why they hold the view. Not a dictionary quote, a synonym, or a restatement of the answer.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer: "By 'fair' I mean that everyone has the same chance to be rewarded for their effort, not just that the rules are applied the same way to everyone.",
    },
  },
  {
    key: "assumptions",
    name: "Probing assumptions",
    socratic: "What could we assume instead?",
    instruction: "What are you taking for granted? Name the one thing that must be true for your answer to work, then what we could assume instead.",
    why: "Every answer rests on something it takes for granted. Naming it shows you exactly where the answer could break.",
    standard:
      "States a hidden premise in one sentence that, if false, would undermine the answer, and offers a reasonable alternative assumption. Not the answer said again in different words.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer:
        "It assumes everyone starts with equal opportunities. We could assume instead that family income and schooling give some people a head start before hard work even counts.",
    },
  },
  {
    key: "evidence",
    name: "Reasons and evidence",
    socratic: "What would be an example?",
    instruction: "What would be an example? Give a specific case, ideally from Singapore or a comparable country, and explain how it supports or challenges your answer.",
    why: "Examples only count when you can explain the mechanism. A comparison with another society or policy tests whether your answer holds beyond one case.",
    standard:
      "Gives at least one concrete, specific example (a policy, event, statistic or case, preferably from Singapore or a comparison with another country) and explains the mechanism, how or why it supports or challenges the answer. 'Some people...' is not an example.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer:
        "Singapore funds bursaries and community self-help groups such as MENDAKI because hard work alone does not close the gap for students from low-income homes. That suggests the system itself recognises that effort is not the only thing deciding success.",
    },
  },
  {
    key: "perspectives",
    name: "Viewpoints and perspectives",
    socratic: "What would be an alternative?",
    instruction: "What would be an alternative? Show how a thoughtful person or group who disagrees would see this, and what they value.",
    why: "Strong answers take the other side at its best. Two reasonable values pulling against each other is where real judgement happens.",
    standard:
      "Identifies another viewpoint, group or competing value that a reasonable person would defend without embarrassment, and explains it fairly. Not a strawman, not a villain, not 'good versus bad'.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer:
        "Some Singaporeans see support for disadvantaged groups as necessary to make the race fair; others see it as favouritism that weakens the reward for effort. One view protects equal opportunity, the other protects equal treatment.",
    },
  },
  {
    key: "implications",
    name: "Implications and consequences",
    socratic: "What generalisations can we make?",
    instruction: "What generalisations can we make? If your reasoning is applied fully, what follows, and who is affected?",
    why: "Following an idea to its consequences shows whether you really accept it, where it needs limits, and what general point you can defend.",
    standard:
      "Traces at least one concrete consequence of the reasoning if applied fully, including an unintended or uncomfortable one, and draws a careful generalisation with its limits.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer:
        "If meritocracy runs with no support, inequality is passed down and widens; with too much intervention, people may resent it. So a society can only call meritocracy fair when it keeps the starting line roughly level.",
    },
  },
  {
    key: "meta",
    name: "Questions about the question",
    socratic: "What was the point of this question?",
    instruction: "What was the point of this question? What makes it hard, and what trade-off sits underneath it?",
    why: "Seeing why a question was asked, and why it is difficult, is what lets you handle the next Application Question like it.",
    standard:
      "Names the purpose of the question or the underlying tension in it (a trade-off between values, missing evidence, a contested definition), not a feeling about the task.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer:
        "The question is really asking whether fairness means equal rules or equal chances. It is hard because both matter, and helping some people catch up can feel unfair to others.",
    },
  },
];

/**
 * Moves that are no longer offered but may still be planned in older tasks and
 * sessions, so their names and examples keep showing correctly.
 */
const RETIRED_MOVES: { key: string; name: string; socratic: string; instruction: string; why: string; standard: string; example: { claim: string; answer: string } }[] = [
  {
    key: "refine",
    name: "Concede and refine",
    socratic: "What does the other side get right?",
    instruction: "Say what the other side gets right, then restate your answer so it is narrower and stronger.",
    why: "A concession that costs you something makes the rest of your answer more believable.",
    standard:
      "Makes a real concession (it costs the original answer something) and restates a narrower, conditional answer. Not a longer version of the same claim.",
    example: {
      claim: EXAMPLE_CLAIM,
      answer: "Hard work matters, but meritocracy is only fair when support makes the starting line roughly equal.",
    },
  },
];

export const MOVE_KEYS = MOVES.map((m) => m.key);

export function getMove(key: string): Move | undefined {
  return MOVES.find((m) => m.key === key) ?? (RETIRED_MOVES.find((m) => m.key === key) as Move | undefined);
}

/** Starting criteria for a GP Application Question task. Teachers can edit them per task. */
export const GP_AQ_CRITERIA = [
  "Responds directly to the Application Question and engages with the author's views in the passage",
  "Explains the key terms and ideas from the passage in my own words",
  "Applies the issue to Singapore with specific, relevant examples",
  "Considers other viewpoints and the limits of the author's argument",
  "Reaches a balanced, well-reasoned evaluation",
];

/** Scaffold levels, after Zimmerman & Kitsantas (2005). */
export const LEVELS = [
  { level: 1, stage: "Observation", what: "Shows a worked example of each Socratic question type before asking." },
  { level: 2, stage: "Emulation", what: "Asks the Socratic question and explains why it matters." },
  { level: 3, stage: "Self-control", what: "Names the question type only and lets the student do it." },
  { level: 4, stage: "Self-regulation", what: "The student chooses which question type to work on next." },
] as const;

export const ATTRIBUTIONS = [
  { key: "strategy", label: "The thinking strategies I used (or didn't use)", controllable: true },
  { key: "effort", label: "How much effort I put in", controllable: true },
  { key: "knowledge", label: "What I already knew about the topic", controllable: true },
  { key: "ability", label: "Whether I'm naturally good at this", controllable: false },
  { key: "task", label: "How hard or easy the question was", controllable: false },
  { key: "luck", label: "Luck", controllable: false },
] as const;

export const GOAL_TYPES = [
  { key: "mastery", label: "Understand the issue better and build a stronger answer" },
  { key: "performance", label: "Get to a correct or good-looking answer" },
  { key: "completion", label: "Just get it done" },
] as const;
