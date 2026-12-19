import "server-only";
import { z } from "zod";

/**
 * Server-side environment. Only non-secret values may be prefixed with
 * NEXT_PUBLIC_. Secrets (API keys) can also be stored encrypted in the database
 * via the admin settings screens; environment values act as defaults.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64 encoded"),
  RUN_WORKER_IN_PROCESS: z.enum(["true", "false"]).default("true"),
  TRUST_PROXY_HEADERS: z.enum(["true", "false"]).default("false"),
  /** "off" turns off the emailed sign-in code (emergency use, e.g. when SMTP is broken). */
  ADMIN_EMAIL_OTP: z.enum(["on", "off"]).default("on"),

  // Optional defaults (can be overridden in Admin > Settings)
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  OPENAI_MODEL: z.string().optional(),
  AMAZON_CREATORS_CREDENTIAL_ID: z.string().optional(),
  AMAZON_CREATORS_CREDENTIAL_SECRET: z.string().optional(),
  AMAZON_CREATORS_CREDENTIAL_VERSION: z.string().optional(),
  AMAZON_PARTNER_TAG: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function siteUrl(): string {
  return env().NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
}
