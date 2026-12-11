// Runs a classroom simulation as a Cloudflare Workflow, so it can take as long as it
// needs and survive restarts. Every app call and model call is a durable step, and
// each action is written to sim_events for the live page.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import app, { type Env } from "../index";
import { llmBrains, runSimulation, type SimOptions, type SimResult } from "../../shared/sim/engine";
import { makeAsk } from "../../shared/sim/llm";
import { scriptedBrains } from "../../shared/sim/scripted";
import { summarise } from "./summary";

export interface SimParams {
  runId: string;
  opts: SimOptions;
}

export class SimWorkflow extends WorkflowEntrypoint<Env, SimParams> {
  async run(event: WorkflowEvent<SimParams>, step: WorkflowStep) {
    const { runId, opts } = event.payload;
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

    await step.do("run:start", async () => {
      await setStatus("running");
      await emit("run:start", "system", "run_started", opts);
      return true;
    });

    const mock = env.COACH_MODE === "mock";
    const brains = mock
      ? scriptedBrains()
      : llmBrains(makeAsk({ apiKey: env.ANTHROPIC_API_KEY, model: env.SIM_MODEL || env.MODEL || "claude-opus-5-5", effort: "medium" }));
    // The agents use the app in-process, through the same routes a browser calls.
    const ctx = this.ctx;
    const fetcher = (req: Request) => Promise.resolve(app.fetch(req, env, ctx));
    const durable = <T>(name: string, fn: () => Promise<T>): Promise<T> =>
      step.do(name, { retries: { limit: 1, delay: "10 seconds" }, timeout: "10 minutes" }, fn as () => Promise<any>) as Promise<T>;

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
      const message = (e as Error).message;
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
