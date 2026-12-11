// Markdown output for command-line runs.
import type { SimResult } from "../shared/sim/engine";
import { PERSONAS } from "../shared/sim/personas";

export type Ev = { actor: string; kind: string; data: any };

export function renderTranscript(nick: string, events: Ev[]): string {
  const out = [`# ${nick}`];
  for (const { kind, data: d } of events) {
    if (kind === "cycle_started") out.push("", `## Session ${d.cycle}: ${d.task}`, `${d.subject} · support level ${d.level} · ${d.question}`, d.prev_strategy ? `Last time's plan shown: "${d.prev_strategy}"` : "");
    else if (kind === "plan") out.push("", `**Plan** (${d.goal_type}): ${d.goal}. Moves ${d.planned_moves.join(" → ")}. Confidence ${d.confidence_pre}/5, interest ${d.interest_pre}/5, predicts ${d.predicted_criteria}.`, `> *${d.thought}*`);
    else if (kind === "app_turns") for (const t of d.turns) out.push("", `${t.role === "coach" ? "**Coach**" : "*App*"} [${t.move ?? "-"}]: ${t.content}${t.meta?.move_satisfied ? " ✓" : ""}`);
    else if (kind === "answer") out.push("", `> *${d.thought}* (frustration ${d.frustration}/10${d.wobble ? `; ${d.wobble}` : ""})`, `**${nick}** [${d.move}]: ${d.text}`);
    else if (["hint", "skip", "give_up"].includes(kind)) out.push("", `> *${d.thought}*`, `- **${kind.replace("_", " ")}** on ${d.move}`);
    else if (kind === "auto_skip") out.push("", `- moves on from ${d.move} (${d.reason})`);
    else if (kind === "choose") out.push("", `- chooses ${d.move}: *${d.thought}*`);
    else if (kind === "checkin") out.push("", `- check-in: on track ${d.on_track}/3, effort ${d.effort}/5, ${d.feeling}${d.need_help ? ", wants help" : ""}`);
    else if (kind === "final") out.push("", `**Final answer:** ${d.final_answer}`, `> *${d.thought}*`);
    else if (kind === "assess") out.push("", "**Self-assessment:**", ...d.self_assessment.map((s: any) => `- ${s.rating}: ${s.criterion}. ${s.evidence}`), `Confidence now ${d.confidence_post}/5`);
    else if (kind === "coach_view") out.push("", `**Coach's view:** predicted ${d.predicted}, self ${d.self_met}, coach ${d.ai_clear} of ${d.criteria}. Weakest link: ${d.ai_assessment?.weakest_link}`);
    else if (kind === "reflect") out.push("", `**Reflection:** cause ${d.attribution} (${d.attribution_note}); satisfaction ${d.satisfaction}/5; next time: "${d.next_strategy}"`, `> *${d.thought}*`);
    else if (kind === "error" || kind === "declined") out.push("", `- ${kind}: ${d.message}`);
  }
  return out.filter((x) => x !== undefined).join("\n");
}

export function renderReport(url: string, model: string, r: SimResult): string {
  const out = [
    "# SRL simulation report",
    `App: ${url} · class ${r.classCode} · agents: ${model} · ${new Date().toISOString().slice(0, 16)}Z`,
    "",
    "## Questions the teacher set",
    `> ${r.design.note_to_class}`,
    "",
    ...r.design.tasks.map((t) => `- **${t.title}** (${t.subject}): ${t.question}\n  - Moves: ${t.moves.join(", ")}\n  - Criteria: ${t.criteria.join("; ")}\n  - Why: ${t.rationale}`),
    "",
    "## SRL indicators",
    "| Student | Session | Goal | Confidence | Predicted / self / coach | Moves done (skipped) | Hints | Attribution | Satisfaction | Level |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const [nick, cs] of Object.entries(r.cycles))
    cs.forEach((fc, i) => {
      const c = fc.cycle;
      out.push(`| ${nick} | ${i + 1}: ${fc.task.title} | ${c.goal_type} | ${c.confidence_pre}→${c.confidence_post} | ${c.predicted_criteria} / ${c.self_met} / ${c.ai_clear} | ${c.done_moves.length - c.skipped_moves.length} (${c.skipped_moves.length}) | ${fc.hints.length} | ${c.attribution} | ${c.satisfaction} | ${c.level} |`);
    });
  out.push("", "## What each persona was designed to show");
  for (const p of Object.values(PERSONAS)) if (r.cycles[p.nickname]) out.push(`- **${p.nickname}, ${p.label}:** ${p.expectedTrace.join("; ")}.`);
  if (r.review) {
    out.push("", "## Teacher's review", r.review.class_summary, "");
    for (const s of r.review.students) out.push(`### ${s.nickname} (next: level ${s.recommended_level})`, s.srl_profile, "", `- Strengths: ${s.strengths}`, `- Concerns: ${s.concerns}`, `- Next step: ${s.next_step}`, "");
    out.push("## Teacher's feedback on the app", r.review.app_feedback);
  }
  if (r.failures.length) out.push("", "## Did not finish", ...r.failures.map((f) => `- ${f}`));
  return out.join("\n");
}
