// The one place the simulated agents call a model. Works in Node and in a Worker.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { Ask } from "./agents";

export class RefusalError extends Error {
  constructor(public category: string | null) {
    super(`The AI declined this step${category ? ` (${category})` : ""}`);
  }
}

export function makeAsk(opts: {
  apiKey?: string;
  model?: string;
  effort?: "low" | "medium" | "high";
  /** Used in a Workflow to count outgoing requests; also lowers the SDK's retries to 1. */
  fetch?: typeof fetch;
}): Ask {
  const client = new Anthropic({
    ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
    ...(opts.fetch ? { fetch: opts.fetch, maxRetries: 1 } : {}),
  });
  const model = opts.model ?? "claude-opus-5-5";
  const effort = opts.effort ?? "medium";
  return async <S extends z.ZodType>(a: { system: string; prompt: string; schema: S; label: string }) => {
    const res = await client.beta.messages.parse({
      model,
      max_tokens: 8000,
      system: a.system,
      messages: [{ role: "user", content: a.prompt }],
      output_config: { effort, format: betaZodOutputFormat(a.schema) },
      // If a safety classifier declines, the API re-runs the call on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (res.stop_reason === "refusal") {
      const d = (res as unknown as { stop_details?: { category?: string | null } }).stop_details;
      throw new RefusalError(d?.category ?? null);
    }
    if (!res.parsed_output) throw new Error(`No structured output for ${a.label} (stop_reason=${res.stop_reason})`);
    return res.parsed_output as z.infer<S>;
  };
}
