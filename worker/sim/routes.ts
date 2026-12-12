// Public API for the /simulation page: start a run, list runs, and poll a run's live events.
import { Hono } from "hono";
import { z } from "zod";
import { PERSONAS, type PersonaKey } from "../../shared/sim/personas";
import type { Env } from "../index";
import type { SimParams } from "./workflow";

const sim = new Hono<{ Bindings: Env }>();

interface RunRow {
  id: string;
  status: string;
  options: string;
  class_code: string | null;
  summary: string | null;
  error: string | null;
  instance_id: string | null;
  created_at: string;
  updated_at: string;
}

const view = (r: RunRow, full = false) => ({
  id: r.id,
  status: r.status,
  options: JSON.parse(r.options),
  created_at: r.created_at,
  updated_at: r.updated_at,
  error: r.error,
  summary: full && r.summary ? JSON.parse(r.summary) : undefined,
  tasks: !full && r.summary ? (JSON.parse(r.summary).tasks as { title: string }[]).map((t) => t.title) : undefined,
});

sim.get("/runs", async (c) => {
  const r = await c.env.DB.prepare("SELECT * FROM sim_runs ORDER BY created_at DESC LIMIT 30").all<RunRow>();
  const today = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM sim_runs WHERE created_at >= datetime('now', '-1 day')").first<{ n: number }>();
  return c.json({ runs: r.results.map((x) => view(x)), today: today?.n ?? 0, daily_limit: dailyLimit(c.env) });
});

const dailyLimit = (env: Env) => Number(env.SIM_DAILY_LIMIT ?? 10) || 10;

sim.post("/runs", async (c) => {
  if (!c.env.SIM_WORKFLOW) return c.json({ error: "Simulations aren't set up on this server." }, 503);
  if (c.env.COACH_MODE !== "mock" && !c.env.ANTHROPIC_API_KEY) return c.json({ error: "The AI isn't configured yet (missing ANTHROPIC_API_KEY)." }, 503);
  const keys = Object.keys(PERSONAS) as [PersonaKey, ...PersonaKey[]];
  const body = z
    .object({
      tasks: z.number().int().min(1).max(3).default(2),
      subjects: z.array(z.string().trim().min(1).max(60)).max(3).optional(),
      personas: z.array(z.enum(keys)).min(1).max(3).default(["defensive", "average", "persistent"]),
      cycles: z.number().int().min(1).max(3).optional(),
    })
    .parse(await c.req.json().catch(() => ({})));

  // Guards, because every run spends real API credit: one run at a time, and a daily cap.
  const active = await c.env.DB.prepare(
    "SELECT id FROM sim_runs WHERE status IN ('queued', 'running') AND updated_at >= datetime('now', '-20 minutes') LIMIT 1",
  ).first<{ id: string }>();
  if (active) return c.json({ error: "A simulation is already running. Watch it, or try again when it finishes.", id: active.id }, 409);
  const today = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM sim_runs WHERE created_at >= datetime('now', '-1 day')").first<{ n: number }>();
  if ((today?.n ?? 0) >= dailyLimit(c.env)) return c.json({ error: `The daily limit of ${dailyLimit(c.env)} simulations has been reached. Past runs can still be watched.` }, 429);

  const id = crypto.randomUUID();
  const opts = { ...body, seed: Math.floor(Math.random() * 1e6) };
  await c.env.DB.prepare("INSERT INTO sim_runs (id, status, options) VALUES (?, 'queued', ?)").bind(id, JSON.stringify(opts)).run();
  await c.env.SIM_WORKFLOW.create({ id, params: { runId: id, opts } satisfies SimParams });
  return c.json({ id });
});

sim.get("/runs/:id", async (c) => {
  const r = await c.env.DB.prepare("SELECT * FROM sim_runs WHERE id = ?").bind(c.req.param("id")).first<RunRow>();
  if (!r) return c.json({ error: "No simulation with that id." }, 404);
  // A run whose workflow died without reporting shows as stalled rather than running forever.
  if ((r.status === "running" || r.status === "queued") && c.env.SIM_WORKFLOW) {
    try {
      // A long run is a chain of Workflow instances; instance_id names the current one.
      const st = await (await c.env.SIM_WORKFLOW.get(r.instance_id ?? r.id)).status();
      if (st.status === "errored" || st.status === "terminated") {
        const msg = st.error?.message ?? `The run ${st.status}.`;
        await c.env.DB.prepare("UPDATE sim_runs SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ?").bind(msg, r.id).run();
        r.status = "failed";
        r.error = msg;
      }
    } catch {}
  }
  return c.json(view(r, true));
});

sim.get("/runs/:id/events", async (c) => {
  const after = Number(c.req.query("after") ?? 0) || 0;
  const r = await c.env.DB.prepare("SELECT id, actor, kind, data, created_at FROM sim_events WHERE run_id = ? AND id > ? ORDER BY id LIMIT 500")
    .bind(c.req.param("id"), after)
    .all<{ id: number; actor: string; kind: string; data: string; created_at: string }>();
  return c.json({ events: r.results.map((e) => ({ ...e, data: JSON.parse(e.data) })) });
});

export default sim;
