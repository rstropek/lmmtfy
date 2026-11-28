import "server-only";
import { z } from "zod";

const envSchema = z.object({
  ENTRA_TENANT_ID: z.string().min(1),
  ENTRA_APP_ID: z.string().min(1),
  ENTRA_CLIENT_SECRET: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().optional(),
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
