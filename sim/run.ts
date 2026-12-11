// Run the whole simulation: the teacher sets up a class and tasks, the three
// student personas each work through full SRL cycles, then the teacher reviews.
//
//   npx tsx run.ts --url https://your-app.workers.dev [options]
//
// Options:
//   --url <base>          App URL (default http://localhost:8787)
//   --admin-code <code>   The app's ADMIN_CODE, if it is set
//   --class <CODE> --teacher-key <KEY>   Use an existing class (and its active tasks) instead of creating one
//   --tasks <n>           Tasks for the teacher to design (default 2)
//   --subjects "A,B"      Subjects for the teacher to use
//   --students a,b,c      Which personas: defensive,average,persistent (default all)
//   --cycles <n>          Cycles per student (default = number of tasks; each cycle uses the next task)
//   --level <1-4>         Override the teacher's starting support level
//   --apply-levels        Let the teacher apply its recommended levels in the app after review
//   --offline             Canned behaviour, no AI calls (plumbing test only)
//   --seed <n>            Random seed for the "bad moment" nudges
//   --out <dir>           Output folder (default sim-output/<timestamp>)
//   --wait                Wait until the app answers /api/health (e.g. right after a deploy), then start
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { StudentApi, TeacherApi, type FullCycle, type Task } from "./api.ts";
import { PERSONAS, type PersonaKey } from "./personas.ts";
import { fit, llmBrain, runCycle, type CycleLog } from "./student.ts";
import { designTasks, reviewClass, type ReviewT, type TaskDesignT } from "./teacher.ts";
import { scriptedBrain, scriptedReview, scriptedTasks } from "./scripted.ts";
import { MODEL } from "./llm.ts";
import { renderCycle, renderReport } from "./report.ts";

const { values: a } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:8787" },
    "admin-code": { type: "string" },
    class: { type: "string" },
    "teacher-key": { type: "string" },
    tasks: { type: "string", default: "2" },
    subjects: { type: "string" },
    students: { type: "string", default: "defensive,average,persistent" },
    cycles: { type: "string" },
    level: { type: "string" },
    "apply-levels": { type: "boolean", default: false },
    offline: { type: "boolean", default: false },
    seed: { type: "string", default: "7" },
    out: { type: "string" },
    wait: { type: "boolean", default: false },
  },
});

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

const offline = a.offline!;
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = a.out ?? `sim-output/${stamp}`;
await mkdir(outDir, { recursive: true });
const log = (s: string) => console.log(s);
log(`SRL simulation -> ${a.url}  (${offline ? "offline, scripted" : `model ${MODEL}`})  output: ${outDir}`);

// 1. Teacher sets up
let teacher: TeacherApi;
let design: TaskDesignT | null = null;
let tasks: Task[];
if (a.class && a["teacher-key"]) {
  teacher = new TeacherApi(a.url!, a.class.toUpperCase(), a["teacher-key"]);
  tasks = (await teacher.classView()).tasks.filter((t: any) => t.active !== false);
  log(`Teacher: using class ${teacher.code} with ${tasks.length} active task(s)`);
} else {
  teacher = await TeacherApi.createClass(a.url!, `SRL simulation ${stamp}`, a["admin-code"]);
  log(`Teacher: created class ${teacher.code}`);
  design = offline ? scriptedTasks() : await designTasks({ count: Number(a.tasks), subjects: a.subjects?.split(",").map((s) => s.trim()) });
  for (const t of design.tasks) {
    const { rationale: _r, source_text, ...rest } = t;
    await teacher.createTask({
      title: fit(rest.title, 1, 120),
      subject: fit(rest.subject, 1, 80),
      question: fit(rest.question, 5, 1000),
      criteria: rest.criteria.slice(0, 6).map((c) => fit(c, 1, 300)),
      moves: rest.moves.length >= 2 ? rest.moves : ["clarify", "refine"],
      ...(source_text.trim() ? { source_text: fit(source_text, 0, 8000) } : {}),
    });
    log(`Teacher: set "${t.title}" (${t.subject}) moves=${t.moves.join(",")}`);
  }
  tasks = (await teacher.classView()).tasks;
  // Oldest first, so cycle 1 uses the first task designed.
  tasks.sort((x: any, y: any) => String(x.created_at).localeCompare(String(y.created_at)));
}
if (!tasks.length) throw new Error("No tasks to work on.");
const startLevel = a.level ? Number(a.level) : (design?.starting_level ?? null);
const nCycles = a.cycles ? Number(a.cycles) : tasks.length;

// 2. Students work
const rand = mulberry32(Number(a.seed));
const keys = a.students!.split(",").map((s) => s.trim()) as PersonaKey[];
const logs: Record<string, CycleLog[]> = {};
const failures: string[] = [];
const studentIds: Record<string, string> = {};
await Promise.all(
  keys.map(async (key) => {
    const persona = PERSONAS[key];
    if (!persona) throw new Error(`Unknown persona ${key}`);
    const api = new StudentApi(a.url!, teacher.code, persona.nickname);
    await api.join();
    const sid = (await teacher.classView()).students.find((s) => s.nickname.toLowerCase() === persona.nickname.toLowerCase())?.id;
    if (sid) studentIds[persona.nickname] = sid;
    if (startLevel && sid) await teacher.setStudentLevel(sid, startLevel);
    const brain = offline ? scriptedBrain(key) : llmBrain;
    const memory: string[] = [];
    logs[key] = [];
    for (let i = 0; i < nCycles; i++) {
      const task = tasks[i % tasks.length];
      const p = (s: string) => log(`${persona.nickname} #${i + 1}${s.startsWith("  ") ? "" : " "}${s}`);
      p(` starts "${task.title}"`);
      let cl: CycleLog;
      try {
        cl = await runCycle({ api, persona, brain, task, memory, rand, log: p });
      } catch (e) {
        const m = `${persona.nickname} cycle ${i + 1} stopped: ${(e as Error).message}`;
        console.error(m);
        failures.push(m);
        break;
      }
      logs[key].push(cl);
      await writeFile(`${outDir}/${persona.nickname}-cycle${i + 1}.md`, renderCycle(persona, cl));
      const r = cl.events.find((e) => e.step === "reflect")?.data as any;
      memory.push(`Session ${i + 1} ("${task.title}"): you put it down to ${r?.attribution}, satisfaction ${r?.satisfaction}/5.`);
    }
  }),
);

// 3. Teacher reviews
const byStudent: Record<string, FullCycle[]> = {};
for (const key of keys) byStudent[PERSONAS[key].nickname] = await Promise.all((logs[key] ?? []).map((l) => teacher.cycle(l.cycleId)));
if (!Object.values(byStudent).some((c) => c.length)) throw new Error(`No cycle completed.\n${failures.join("\n")}`);
const review: ReviewT = offline ? scriptedReview(byStudent) : await reviewClass(byStudent);
if (a["apply-levels"]) {
  for (const s of review.students) if (studentIds[s.nickname]) await teacher.setStudentLevel(studentIds[s.nickname], s.recommended_level);
}

await writeFile(`${outDir}/cycles.csv`, await teacher.exportCsv("cycles"));
await writeFile(`${outDir}/events.csv`, await teacher.exportCsv("events"));
await writeFile(`${outDir}/raw.json`, JSON.stringify({ classCode: teacher.code, design, logs, review }, null, 1));
const failNote = failures.length ? `\n\n## Cycles that did not finish\n${failures.map((f) => `- ${f}`).join("\n")}\n` : "";
await writeFile(`${outDir}/REPORT.md`, renderReport({ url: a.url!, classCode: teacher.code, model: offline ? "offline (scripted)" : MODEL, design, tasks, keys, byStudent, logs, review }) + failNote);
if (failures.length) console.error(`Some cycles did not finish:\n${failures.join("\n")}`);
log(`Done. Class ${teacher.code} (teacher key ${teacher.teacherKey}, not saved in the report). Report: ${outDir}/REPORT.md`);
