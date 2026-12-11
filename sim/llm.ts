// Thin wrapper over the Claude API used by every simulated agent.
// Each call asks for structured JSON (validated with zod) so the harness can
// feed the agent's choices straight into the app's API.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

const client = new Anthropic(); // ANTHROPIC_API_KEY, or an `ant auth login` profile

export const MODEL = process.env.SIM_MODEL ?? "claude-opus-5-5";
const EFFORT = (process.env.SIM_EFFORT ?? "medium") as "low" | "medium" | "high";

export type Turn = { role: "user" | "assistant"; content: string };

export async function ask<S extends z.ZodType>(opts: {
  system: string;
  messages: Turn[];
  schema: S;
}): Promise<z.infer<S>> {
  const res = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    system: opts.system,
    messages: opts.messages,
    output_config: { effort: EFFORT, format: betaZodOutputFormat(opts.schema) },
    // If a safety classifier declines, the API re-runs the call on a fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  if (res.stop_reason === "refusal") {
    const d = (res as any).stop_details;
    console.error(`REFUSAL model=${res.model} category=${d?.category} explanation=${d?.explanation} iterations=${JSON.stringify((res.usage as any).iterations ?? null)}`);
    console.error(`REFUSAL prompt tail: ${opts.messages.at(-1)?.content.slice(-600).replace(/\n/g, " | ")}`);
    throw new Error(`Model declined the request (${d?.category ?? "no category"})`);
  }
  if (!res.parsed_output) throw new Error(`No structured output (stop_reason=${res.stop_reason})`);
  return res.parsed_output as z.infer<S>;
}
