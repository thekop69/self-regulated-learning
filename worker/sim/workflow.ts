// Runs a classroom simulation as a chain of Cloudflare Workflow instances ("parts").
//
// Why parts: on the Workers free plan one Workflow instance may make only 50 outgoing
// requests, and a whole class makes 50-150 Claude calls. So each part counts its calls
// (the student agents' and the app coach's) and, once near the budget, stops at the
// next step boundary and starts the next part. Every finished step is saved in
// sim_steps; a new part replays the engine from the top, takes saved results instead of
// calling anything, and carries on where the last part stopped. Each action is also
// written to sim_events for the live page.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import app, { type Env } from "../index";
import { PauseRun, llmBrains, runSimulation, type SimOptions, type SimResult } from "../../shared/sim/engine";
import { makeAsk } from "../../shared/sim/llm";
import { scriptedBrains } from "../../shared/sim/scripted";
import { summarise } from "./summary";

export interface SimParams {
  runId: string;
  opts: SimOptions;
  /** 1 for the first part; later parts are started by the one before. */
  part?: number;
}

/** Outgoing calls one part may start; the hard limit is 50 and up to 3 steps (2 calls each) can be in flight. */
const CALL_BUDGET = 34;
/** A run that needs more parts than this is stuck, not slow. */
const MAX_PARTS = 40;

export { instanceId } from "./ids";
import { instanceId } from "./ids";

export class SimWorkflow extends WorkflowEntrypoint<Env, SimParams> {
  async run(event: WorkflowEvent<SimParams>, step: WorkflowStep) {
    const { runId, opts } = event.payload;
    const part = event.payload.part ?? 1;
    const env = this.env;
    const db = env.DB;
    const emit = async (key: string, actor: string, kind: string, data: unknown) => {
      await db
        .prepare("INSERT OR IGNORE INTO sim_events (run_id, key, actor, kind, data) VALUES (?, ?, ?, ?, ?)")
        .bind(runId, key, actor, kind, JSON.stringify(data ?? null))
        .run();
    };
    const setStatus = (status: string, extra: { summary?: unknown; error?: string; class_code?: string } = {}) =>
      db
        .prepare("UPDATE sim_runs SET status = ?, summary = COALESCE(?, summary), error = COALESCE(?, error), class_code = COALESCE(?, class_code), updated_at = datetime('now') WHERE id = ?")
        .bind(status, extra.summary ? JSON.stringify(extra.summary) : null, extra.error ?? null, extra.class_code ?? null, runId)
        .run();
    const fail = (message: string) =>
      step.do(`run:failed:${part}`, async () => {
        await emit("run:failed", "system", "run_failed", { message });
        await setStatus("failed", { error: message });
        return true;
      });

    await step.do(`run:start:${part}`, async () => {
      await db.prepare("UPDATE sim_runs SET part = ? WHERE id = ?").bind(part, runId).run();
      await setStatus("running");
      if (part === 1) await emit("run:start", "system", "run_started", opts);
      return true;
    });
    if (part > MAX_PARTS) {
      await fail(`The run needed more than ${MAX_PARTS} parts, so it was stopped.`);
      return;
    }

    // Results of steps finished in earlier parts, loaded in pages to keep each read small.
    const done = new Map<string, unknown>();
    for (let offset = 0; ; offset += 50) {
      const page = await db.prepare("SELECT name, result FROM sim_steps WHERE run_id = ? ORDER BY rowid LIMIT 50 OFFSET ?").bind(runId, offset).all<{ name: string; result: string }>();
      for (const r of page.results) done.set(r.name, JSON.parse(r.result));
      if (page.results.length < 50) break;
    }

    // Count every outgoing request this part makes, the app coach's included.
    let calls = 0;
    let newSteps = 0;
    const stepBudget = Number(env.SIM_STEP_BUDGET) || Infinity;
    const countingFetch: typeof fetch = (input, init) => {
      calls++;
      return fetch(input, init);
    };
    const overBudget = () => calls >= CALL_BUDGET || newSteps >= stepBudget;

    const mock = env.COACH_MODE === "mock";
    const brains = mock
      ? scriptedBrains()
      : llmBrains(makeAsk({ apiKey: env.ANTHROPIC_API_KEY, model: env.SIM_MODEL || env.MODEL || "claude-opus-5-5", effort: "medium", fetch: countingFetch }));
    // The agents use the app in-process, through the same routes a browser calls.
    const appEnv: Env = { ...env, SIM_FETCH: countingFetch };
    const ctx = this.ctx;
    const fetcher = (req: Request) => Promise.resolve(app.fetch(req, appEnv, ctx));

    const saved = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
      if (done.has(name)) return done.get(name) as T;
      if (overBudget()) throw new PauseRun();
      newSteps++;
      let result: T;
      try {
        result = await fn();
      } catch (e) {
        // One retry after a pause; if this part is nearly out of calls, retry in the next part instead.
        if (e instanceof PauseRun) throw e;
        if (overBudget()) throw new PauseRun();
        await new Promise((r) => setTimeout(r, 10_000));
        result = await fn();
      }
      await db.prepare("INSERT OR REPLACE INTO sim_steps (run_id, name, result) VALUES (?, ?, ?)").bind(runId, name, JSON.stringify(result ?? null)).run();
      done.set(name, result ?? null);
      return result;
    };

    let result: SimResult;
    try {
      result = await runSimulation({
        brains,
        fetcher,
        base: "https://app.internal",
        adminCode: env.ADMIN_CODE,
        className: `Simulation ${runId.slice(0, 8)}`,
        step: saved,
        emit,
        opts,
      });
    } catch (e) {
      if (e instanceof PauseRun) {
        await step.do(`run:continue:${part}`, async () => {
          const next = part + 1;
          try {
            await env.SIM_WORKFLOW!.create({ id: instanceId(runId, next), params: { runId, opts, part: next } satisfies SimParams });
          } catch (err) {
            // Already created by an earlier attempt of this step.
            if (!/already exists/i.test((err as Error).message)) throw err;
          }
          await db.prepare("UPDATE sim_runs SET part = ?, updated_at = datetime('now') WHERE id = ?").bind(next, runId).run();
          return true;
        });
        return;
      }
      await fail((e as Error).message);
      return;
    }

    await step.do("run:finish", async () => {
      const summary = summarise(result);
      const failed = Object.values(result.cycles).every((c) => c.length === 0);
      await emit("run:finish", "system", failed ? "run_failed" : "run_done", { failures: result.failures });
      await setStatus(failed ? "failed" : "done", { summary, class_code: result.classCode, error: result.failures.join("\n") || undefined });
      return true;
    });
  }
}
