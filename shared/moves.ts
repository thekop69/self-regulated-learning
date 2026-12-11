// The thinking moves used inside the Performance phase.
// Merged and generalised from the Socratic Questioning Assistant (7 stages)
// and Faultline (5 moves) so they work in any subject.

export type MoveKey =
  | "clarify"
  | "assumptions"
  | "evidence"
  | "perspectives"
  | "implications"
  | "refine"
  | "meta";

export interface Move {
  key: MoveKey;
  name: string;
  /** One-line instruction shown to the student (the level-3 "name the move only" prompt). */
  instruction: string;
  /** Why the move matters: shown at level 2, and to teachers. */
  why: string;
  /** What a good answer does, given to the coach as its standard. */
  standard: string;
  /** A short worked example on a neutral topic, shown at level 1 and as hint 3. */
  example: { claim: string; answer: string };
}

export const MOVES: Move[] = [
  {
    key: "clarify",
    name: "Clarify",
    instruction: "Define the key word in your answer so precisely that someone could disagree with your definition.",
    why: "Vague words hide weak reasoning. Pinning down the word doing the most work is where precision starts.",
    standard:
      "Names the load-bearing term and defines it in the student's own words, specifically enough to be contestable. Not a dictionary quote, a synonym, or a restatement of the answer.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer: "By 'disciplined' I mean students follow class routines without reminders, not that they are quieter or more obedient.",
    },
  },
  {
    key: "assumptions",
    name: "Find the assumption",
    instruction: "State the one thing that must be true for your answer to work.",
    why: "Every answer rests on something it takes for granted. Naming it shows you exactly where the answer could break.",
    standard:
      "States a single hidden premise as one sentence that, if false, would undermine the answer. Not the answer said again in different words.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer: "It assumes that what students wear changes how they think about school, rather than just how they look.",
    },
  },
  {
    key: "evidence",
    name: "Test with evidence",
    instruction: "Give a concrete case that supports your answer, a case that challenges it, and explain how each one works.",
    why: "Examples only count when you can explain the mechanism. A counter-case tests whether your answer survives contact with reality.",
    standard:
      "Gives at least one concrete, specific case and one counter-case, and explains the mechanism (how or why), not just the outcome. 'Some people...' is not a case.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer:
        "A school that brought in uniforms also changed its start-of-day routine, so the routine, not the clothes, may explain the change. Schools without uniforms in Finland report strong classroom focus, because trust and autonomy are built in other ways.",
    },
  },
  {
    key: "perspectives",
    name: "Consider perspectives",
    instruction: "How would a thoughtful person who disagrees see this? Name what they value that your answer costs.",
    why: "Strong answers take the other side at its best. Two reasonable values pulling against each other is where real judgement happens.",
    standard:
      "Identifies another viewpoint or competing value that a reasonable person would defend without embarrassment. Not a strawman, not a villain, not 'good versus bad'.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer:
        "A parent might value self-expression and say identity matters at an age when students are working out who they are. My answer protects order; theirs protects individuality.",
    },
  },
  {
    key: "implications",
    name: "Follow the implications",
    instruction: "If your reasoning is pushed all the way, what follows? What would happen, and who would be affected?",
    why: "Following an idea to its consequences shows whether you really accept it, and where it needs limits.",
    standard:
      "Traces at least one concrete consequence of the reasoning if applied fully, including an unintended or uncomfortable one.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer:
        "If appearance drives discipline, schools should also regulate hairstyles and bags, which would push the cost onto families and treat conformity as the goal.",
    },
  },
  {
    key: "refine",
    name: "Concede and refine",
    instruction: "Say what the other side gets right, then restate your answer so it is narrower and stronger.",
    why: "A concession that costs you something makes the rest of your answer more believable. The refined answer is what you will actually defend.",
    standard:
      "Makes a real concession (it costs the original answer something) and restates a narrower, conditional answer. Not a longer version of the same claim.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer:
        "Uniforms alone probably don't create discipline. Uniforms can support discipline when they are part of a consistent school routine, but only if families can afford them.",
    },
  },
  {
    key: "meta",
    name: "Reflect on the question",
    instruction: "What made this question hard? What trade-off sits underneath it?",
    why: "Seeing why a question is difficult is what lets you handle the next one like it.",
    standard:
      "Names the underlying tension or difficulty in the question itself (a trade-off, missing evidence, a contested definition), not a feeling about the task.",
    example: {
      claim: "School uniforms make students more disciplined.",
      answer:
        "It is hard because discipline is hard to measure, and the question quietly sets order against individuality, which are both worth having.",
    },
  },
];

export const MOVE_KEYS = MOVES.map((m) => m.key);

export function getMove(key: string): Move | undefined {
  return MOVES.find((m) => m.key === key);
}

/** Scaffold levels, after Zimmerman & Kitsantas (2005). */
export const LEVELS = [
  { level: 1, stage: "Observation", what: "Shows a worked example of each move before asking." },
  { level: 2, stage: "Emulation", what: "Asks the move's question and explains why it matters." },
  { level: 3, stage: "Self-control", what: "Names the move only and lets the student do it." },
  { level: 4, stage: "Self-regulation", what: "The student chooses which move to make next." },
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
