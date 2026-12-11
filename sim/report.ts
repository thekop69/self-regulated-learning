// Markdown output: one transcript per cycle, and a summary report.
import type { FullCycle, Task } from "./api.ts";
import { PERSONAS, type Persona, type PersonaKey } from "./personas.ts";
import type { CycleLog } from "./student.ts";
import type { ReviewT, TaskDesignT } from "./teacher.ts";

const q = (s: unknown) => String(s ?? "").replace(/\n/g, "\n> ");

export function renderCycle(p: Persona, l: CycleLog): string {
  const fc = l.final!;
  const c = fc.cycle;
  const ev = (step: string) => l.events.find((e) => e.step === step)?.data as any;
  const plan = ev("forethought");
  const out: string[] = [
    `# ${p.nickname} (${p.label}): ${fc.task.title}`,
    `Subject: ${fc.task.subject} · Support level ${c.level} · Question: ${fc.task.question}`,
    "",
    "## 1. Forethought",
    c.prev_strategy ? `Last time's plan shown: "${c.prev_strategy}"` : "",
    `- Restated task: ${plan.restated_task}`,
    `- Goal (${plan.goal_type}): ${plan.goal}`,
    `- Planned moves: ${c.planned_moves.join(" → ")}`,
    `- Strategy: ${plan.strategy_plan || "-"}`,
    `- Confidence ${plan.confidence_pre}/5 · interest ${plan.interest_pre}/5 · predicts ${plan.predicted_criteria}/${fc.task.criteria.length} criteria`,
    `- *Thinking: ${plan.inner_thought}*`,
    "",
    "## 2. Performance",
  ];
  // Interleave the app's transcript with the student's private thoughts and check-ins.
  const steps = l.events.filter((e) => e.step === "step" || e.step === "checkin" || e.step === "give_up" || e.step === "auto_skip" || e.step === "choose");
  let si = 0;
  for (const t of fc.turns) {
    if (t.role === "student" || (t.role === "card" && (t.meta.kind === "hint" || t.meta.kind === "skipped"))) {
      // print private thoughts that led to this action
      while (si < steps.length) {
        const e = steps[si++];
        const d = e.data as any;
        if (e.step === "step") {
          out.push(`> *${p.nickname} thinks: ${d.inner_thought}${d.wobble ? ` [${d.wobble}]` : ""} (frustration ${d.frustration}/10, chooses ${d.action})*`);
          break;
        }
        if (e.step === "checkin") out.push(`- **Check-in:** on track ${d.on_track}/3, effort ${d.effort}/5, feeling ${d.feeling}, needs help: ${d.need_help}`);
        if (e.step === "give_up") out.push(`- **Gives up** on the remaining moves at "${d.move}"`);
        if (e.step === "auto_skip") {
          out.push(`- **Moves on** from ${d.move} (${d.reason})`);
          break;
        }
        if (e.step === "choose") out.push(`- **Chooses** ${d.move}: *${d.inner_thought}*`);
      }
    }
    const who = t.role === "student" ? `**${p.nickname}**` : t.role === "coach" ? "**Coach**" : "*App*";
    let line = `${who} [${t.move ?? "-"}]: ${t.content}`;
    if (t.meta.move_satisfied !== undefined) line += t.meta.move_satisfied ? "  ✓" : "";
    out.push(line, "");
    if (t.meta.teacher_note) out.push(`  - teacher note: ${t.meta.teacher_note}`, "");
  }
  for (; si < steps.length; si++) {
    const d = steps[si].data as any;
    if (steps[si].step === "checkin") out.push(`- **Check-in:** on track ${d.on_track}/3, effort ${d.effort}/5, feeling ${d.feeling}, needs help: ${d.need_help}`);
    if (steps[si].step === "give_up") out.push(`- **Gives up** on the remaining moves at "${d.move}"`);
  }
  const fin = ev("final");
  const as = ev("assess");
  const rf = ev("reflect");
  out.push(
    "## 3. Self-reflection",
    `**Final answer:**\n> ${q(fc.map.final)}`,
    `*Thinking: ${fin.inner_thought}*`,
    "",
    "| Criterion | Self | Evidence | Coach saw |",
    "| --- | --- | --- | --- |",
    ...fc.task.criteria.map((cr, i) => {
      const s = (c.self_assessment as any[] | null)?.[i];
      const ai = c.ai_assessment?.criteria[i];
      return `| ${cr} | ${s?.rating ?? "-"} | ${String(s?.evidence ?? "").replace(/\|/g, "/")} | ${ai?.evidence_seen ?? "-"}: ${String(ai?.note ?? "").replace(/\|/g, "/")} |`;
    }),
    "",
    `Confidence ${c.confidence_pre} → ${c.confidence_post}. Predicted ${c.predicted_criteria}, self-judged ${c.self_met}, coach ${c.ai_clear}. *${as.inner_thought}*`,
    c.ai_assessment ? `Coach: weakest link: ${c.ai_assessment.weakest_link} What changed: ${c.ai_assessment.what_changed}` : "",
    "",
    `- Attribution: **${rf.attribution}** (${rf.attribution_note})`,
    `- Satisfaction ${rf.satisfaction}/5`,
    `- Next time: "${rf.next_strategy}"`,
    `- *Thinking: ${rf.inner_thought}*`,
    fc.level_change ? `- Level change: ${JSON.stringify(fc.level_change)}` : "",
  );
  return out.filter((x) => x !== undefined).join("\n");
}

export function renderReport(r: {
  url: string;
  classCode: string;
  model: string;
  design: TaskDesignT | null;
  tasks: Task[];
  keys: PersonaKey[];
  byStudent: Record<string, FullCycle[]>;
  logs: Record<string, CycleLog[]>;
  review: ReviewT;
}): string {
  const out = [
    "# SRL simulation report",
    `App: ${r.url} · class ${r.classCode} · agents: ${r.model} · ${new Date().toISOString().slice(0, 16)}Z`,
    "",
    "## Tasks the teacher set",
    ...(r.design ? [`> ${r.design.note_to_class}`, `Starting support level: ${r.design.starting_level}`, ""] : []),
    ...r.tasks.map((t) => {
      const d = r.design?.tasks.find((x) => x.title === t.title);
      return `- **${t.title}** (${t.subject}): ${t.question}\n  - Moves: ${t.moves.join(", ")}\n  - Criteria: ${t.criteria.join("; ")}${d ? `\n  - Why: ${d.rationale}` : ""}`;
    }),
    "",
    "## SRL indicators by student",
    "| Student | Session | Goal type | Conf pre→post | Predicted / self / coach | Moves done (skipped) | Hints | Attribution | Satisfaction | Level |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const key of r.keys) {
    const p = PERSONAS[key];
    (r.byStudent[p.nickname] ?? []).forEach((fc, i) => {
      const c = fc.cycle as any;
      out.push(
        `| ${p.nickname} (${p.label}) | ${i + 1}: ${fc.task.title} | ${c.goal_type} | ${c.confidence_pre}→${c.confidence_post} | ${c.predicted_criteria} / ${c.self_met} / ${c.ai_clear} | ${c.done_moves.length - c.skipped_moves.length} (${c.skipped_moves.length}) | ${fc.hints.length} | ${c.attribution} | ${c.satisfaction} | ${c.level} |`,
      );
    });
  }
  out.push("", "## Does each persona behave as designed?");
  for (const key of r.keys) {
    const p = PERSONAS[key];
    out.push(`**${p.nickname}: ${p.label}.** Expected: ${p.expectedTrace.join("; ")}.`, "");
  }
  out.push("## Teacher's review", r.review.class_summary, "");
  for (const s of r.review.students) {
    out.push(
      `### ${s.nickname} (recommended level ${s.recommended_level})`,
      s.srl_profile,
      "",
      `- Strengths: ${s.strengths}`,
      `- Concerns: ${s.concerns}`,
      `- Next step: ${s.next_step}`,
      "",
    );
  }
  out.push("## Teacher's feedback on the app", r.review.app_feedback, "", "## Files", "- `<Name>-cycleN.md`: full transcript of each cycle with the student's private thinking", "- `cycles.csv`, `events.csv`: the app's own teacher exports", "- `raw.json`: everything above as data");
  return out.join("\n");
}
