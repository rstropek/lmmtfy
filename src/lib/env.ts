import "server-only";
import { z } from "zod";

const envSchema = z.object({
  ENTRA_TENANT_ID: z.string().min(1),
  ENTRA_APP_ID: z.string().min(1),
  ENTRA_CLIENT_SECRET: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().optional(),
  /** e.g. https://<resource>.openai.azure.com/ — auth via DefaultAzureCredential. */
  AZURE_OPENAI_ENDPOINT: z.url().optional(),
  /** Azure OpenAI deployment used for cheap per-message tasks (categorization). */
  AI_SMALL_MODEL: z.string().min(1).default("gpt-6-luna"),
  /** Azure OpenAI deployment for the email processing agent. */
  AI_LARGE_MODEL: z.string().min(1).default("gpt-6.2-sol"),
  /** Reasoning effort of the agent (compare latency/quality). */
  AI_REASONING_EFFORT: z
    .enum(["low", "medium", "high", "xhigh"])
    .default("high"),
  /** Limits per agent run; hitting one ends the run with what it has. */
  AGENT_MAX_STEPS: z.coerce.number().int().min(3).default(25),
  AGENT_MAX_SECONDS: z.coerce.number().int().min(30).default(300),
  AGENT_MAX_TOKENS: z.coerce.number().int().min(10_000).default(1_000_000),
  APP_BASE_URL: z.url().default("http://localhost:24671"),
  SQLITE_DIR: z.string().min(1).default("./data"),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Validated server environment. Read lazily so `next build` works without secrets. */
export function env(): Env {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(
        `Invalid environment configuration:\n${z.prettifyError(parsed.error)}`,
      );
    }
    cached = parsed.data;
  }
  return cached;
}
