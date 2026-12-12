// Runs a classroom simulation as a Cloudflare Workflow, so it can take as long as it
// needs and survive restarts. Every app call and model call is a durable step, and
// each action is written to sim_events for the live page.
//
// On the Workers Free plan one Workflow instance may make only 50 outgoing requests,
// and a run needs 100 or more model calls. So a run is a chain of instances: each one
// counts its model requests (the agents' and the in-app coach's), and before a step
// could go past its budget it stops and starts the next instance. Every finished step's
// output is kept in sim_steps, so the next instance replays up to where this one
// stopped without calling anything, then carries on.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import app, { type Env } from "../index";
import { HandoffError, llmBrains, runSimulation, type SimOptions, type SimResult } from "../../shared/sim/engine";
import { makeAsk } from "../../shared/sim/llm";
import { scriptedBrains } from "../../shared/sim/scripted";
import { summarise } from "./summary";

export interface SimParams {
  runId: string;
  opts: SimOptions;
  /** Position in the chain of instances; 0 (or missing) for the first. */
  gen?: number;
  /** Steps that already failed once and were handed on to be tried again. */
  retried?: string[];
}

/** Model requests per step, at most: a student's call and the coach's, each with one SDK retry. */
const PER_STEP = 4;
/** Stops a run that keeps handing over without getting anywhere. */
const MAX_GEN = 60;
/** Errors worth one more try in a fresh instance: a lost connection, the request limit, an app 5xx. */
const TRANSIENT = /APIConnectionError|Connection error|Too many subrequests|-> 5\d\d/i;

export class SimWorkflow extends WorkflowEntrypoint<Env, SimParams> {
  async run(event: WorkflowEvent<SimParams>, step: WorkflowStep) {
    const { runId, opts } = event.payload;
    const gen = event.payload.gen ?? 0;
    const retried = new Set(event.payload.retried ?? []);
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

    if (gen === 0) {
      await step.do("run:start", async () => {
        await setStatus("running");
        await emit("run:start", "system", "run_started", opts);
        return true;
      });
    }

    // ---- This instance's budget ----
    const callBudget = Number(env.SIM_CALL_BUDGET ?? 40) || 40;
    const maxSteps = Number(env.SIM_MAX_STEPS ?? 200) || 200;
    let calls = 0; // model requests made so far by this instance
    let inFlight = 0; // steps running now (the students work in parallel)
    let fresh = 0; // steps this instance has run (not replayed)
    let handingOff = false;
    const retryNext = new Set<string>();
    const countingFetch: typeof fetch = (input, init) => {
      calls++;
      return fetch(input, init);
    };

    // Outputs of the steps earlier instances finished, loaded once (parsed only when replayed).
    const done = new Map<string, string>();
    if (gen > 0) {
      const rows = await db.prepare("SELECT name, output FROM sim_steps WHERE run_id = ?").bind(runId).all<{ name: string; output: string }>();
      for (const r of rows.results) done.set(r.name, r.output);
    }

    const mock = env.COACH_MODE === "mock";
    const brains = mock
      ? scriptedBrains()
      : llmBrains(makeAsk({ apiKey: env.ANTHROPIC_API_KEY, model: env.SIM_MODEL || env.MODEL || "claude-opus-5-5", effort: "medium", fetch: countingFetch }));
    // The agents use the app in-process, through the same routes a browser calls.
    // SIM_FETCH makes the app's coach count its model requests against this instance too.
    const ctx = this.ctx;
    const appEnv: Env = { ...env, SIM_FETCH: countingFetch };
    const fetcher = (req: Request) => Promise.resolve(app.fetch(req, appEnv, ctx));

    const durable = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
      const cached = done.get(name);
      if (cached !== undefined) return (JSON.parse(cached) as { v: T }).v;
      if (handingOff || calls + (inFlight + 1) * PER_STEP > callBudget || fresh >= maxSteps) {
        handingOff = true;
        throw new HandoffError(`Instance ${gen} used ${calls} model requests in ${fresh} steps; handing over.`);
      }
      inFlight++;
      fresh++;
      try {
        return (await step.do(name, { retries: { limit: 0, delay: "1 second" }, timeout: "10 minutes" }, async () => {
          const out = await fn();
          await db
            .prepare("INSERT OR REPLACE INTO sim_steps (run_id, name, output) VALUES (?, ?, ?)")
            .bind(runId, name, JSON.stringify({ v: out ?? null }))
            .run();
          return out as any;
        })) as T;
      } catch (e) {
        const message = (e as Error).message ?? String(e);
        // A lost connection or an app 5xx (usually the coach losing its connection):
        // give it one more try in a fresh instance before calling it a failure.
        if (TRANSIENT.test(message) && !retried.has(name) && gen < MAX_GEN) {
          handingOff = true;
          retryNext.add(name);
          throw new HandoffError(`${name} failed (${message}); trying again in a fresh instance.`, name);
        }
        throw e;
      } finally {
        inFlight--;
      }
    };

    let result: SimResult;
    try {
      result = await runSimulation({
        brains,
        fetcher,
        base: "https://app.internal",
        adminCode: env.ADMIN_CODE,
        className: `Simulation ${runId.slice(0, 8)}`,
        step: durable,
        emit,
        opts,
      });
    } catch (e) {
      if (e instanceof HandoffError && gen < MAX_GEN) {
        const next = `${runId}-g${gen + 1}`;
        await step.do("run:handoff", async () => {
          const params: SimParams = { runId, opts, gen: gen + 1, retried: [...retried, ...retryNext] };
          try {
            await env.SIM_WORKFLOW!.create({ id: next, params });
          } catch (err) {
            // Already created by an earlier try of this step.
            if (!/already exists/i.test((err as Error).message)) throw err;
          }
          await db.prepare("UPDATE sim_runs SET instance_id = ?, updated_at = datetime('now') WHERE id = ?").bind(next, runId).run();
          return next;
        });
        return;
      }
      const message = e instanceof HandoffError ? `The run handed over ${MAX_GEN} times without finishing.` : (e as Error).message;
      await step.do("run:failed", async () => {
        await emit("run:failed", "system", "run_failed", { message });
        await setStatus("failed", { error: message });
        return true;
      });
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
