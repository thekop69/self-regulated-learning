// Command-line runner for the classroom simulation (the website's /simulation page
// runs the same engine in the background). Uses the app over HTTP, like a browser.
//
//   npx tsx run.ts --url https://srl.gnsiva.org --admin-code <ADMIN_CODE> [options]
//
//   --tasks <n>            Questions for the teacher to set (default 2)
//   --subjects "A,B"       Subjects for the teacher to use
//   --students a,b,c       defensive,average,persistent (default all)
//   --cycles <n>           Cycles per student (default: one per question)
//   --level <1-4>          Override the teacher's starting support level
//   --offline              Canned behaviour, no AI calls (plumbing test against COACH_MODE=mock)
//   --seed <n>             Random seed for the "bad moment" nudges
//   --wait                 Wait until the app answers /api/health, then start
//   --out <dir>            Output folder (default sim-output/<timestamp>)
// Model: SIM_MODEL (default claude-opus-5-5). Credentials: ANTHROPIC_API_KEY or `ant auth login`.
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { llmBrains, runSimulation } from "../shared/sim/engine";
import { makeAsk } from "../shared/sim/llm";
import { scriptedBrains } from "../shared/sim/scripted";
import { PERSONAS, type PersonaKey } from "../shared/sim/personas";
import { TeacherClient } from "../shared/sim/client";
import { renderReport, renderTranscript, type Ev } from "./report";

const { values: a } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:8787" },
    "admin-code": { type: "string" },
    tasks: { type: "string", default: "2" },
    subjects: { type: "string" },
    students: { type: "string", default: "defensive,average,persistent" },
    cycles: { type: "string" },
    level: { type: "string" },
    offline: { type: "boolean", default: false },
    seed: { type: "string", default: "7" },
    wait: { type: "boolean", default: false },
    out: { type: "string" },
  },
});

if (a.wait) {
  console.log(`Waiting for ${a.url} to come online...`);
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(new URL("/api/health", a.url))).ok) break;
    } catch {}
    if (i > 360) throw new Error("App did not come online within 30 minutes.");
    await new Promise((r) => setTimeout(r, 5000));
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = a.out ?? `sim-output/${stamp}`;
await mkdir(outDir, { recursive: true });
const model = process.env.SIM_MODEL ?? "claude-opus-5-5";
console.log(`SRL simulation -> ${a.url} (${a.offline ? "offline, scripted" : `model ${model}`}) output: ${outDir}`);

const events: Ev[] = [];
const personas = a.students!.split(",").map((s) => s.trim()) as PersonaKey[];
for (const p of personas) if (!PERSONAS[p]) throw new Error(`Unknown persona ${p}`);

const result = await runSimulation({
  brains: a.offline ? scriptedBrains() : llmBrains(makeAsk({ model, effort: "medium" })),
  fetcher: (req) => fetch(req),
  base: a.url!,
  adminCode: a["admin-code"],
  className: `SRL simulation ${stamp}`,
  step: (_name, fn) => fn(),
  emit: async (_key, actor, kind, data) => {
    events.push({ actor, kind, data });
    const d = data as any;
    const line =
      kind === "task_set" ? `set "${d.title}" (${d.subject})` :
      kind === "answer" ? `[${d.move}] ${String(d.text).slice(0, 80).replace(/\n/g, " ")}` :
      kind === "cycle_started" ? `starts session ${d.cycle}: "${d.task}"` :
      ["hint", "skip", "give_up", "auto_skip", "reflect", "error", "class_created", "declined"].includes(kind) ? `${kind} ${JSON.stringify(d).slice(0, 100)}` : "";
    if (line) console.log(`${actor.padEnd(8)} ${line}`);
  },
  opts: {
    tasks: Number(a.tasks),
    subjects: a.subjects?.split(",").map((s) => s.trim()).filter(Boolean),
    personas,
    cycles: a.cycles ? Number(a.cycles) : undefined,
    level: a.level ? Number(a.level) : null,
    seed: Number(a.seed),
  },
});

const teacher = new TeacherClient((req) => fetch(req), a.url!, result.classCode, result.teacherKey);
for (const p of personas) {
  const nick = PERSONAS[p].nickname;
  await writeFile(`${outDir}/${nick}.md`, renderTranscript(nick, events.filter((e) => e.actor === nick)));
}
await writeFile(`${outDir}/cycles.csv`, await teacher.exportCsv("cycles"));
await writeFile(`${outDir}/events.csv`, await teacher.exportCsv("events"));
await writeFile(`${outDir}/raw.json`, JSON.stringify({ ...result, teacherKey: undefined, events }, null, 1));
await writeFile(`${outDir}/REPORT.md`, renderReport(a.url!, model, result));
if (result.failures.length) console.error(`Some students did not finish:\n${result.failures.join("\n")}`);
console.log(`Done. Class ${result.classCode} (teacher key ${result.teacherKey}, not saved). Report: ${outDir}/REPORT.md`);
if (Object.values(result.cycles).every((c) => c.length === 0)) process.exit(1);
