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
  APP_BASE_URL: z.url().default("http://localhost:3000"),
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
