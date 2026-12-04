import { z } from "zod";
import cron from "node-cron";

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  DIRECT_URL: z.string().url(),
  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-3-5-haiku-latest"),
  HUNTER_API_KEY: z.string().min(1).optional(),
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_ALLOWED_CHAT_IDS: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().regex(/^-?\d+$/, "must contain numeric chat IDs")).min(1)),
  POLL_CRON: z
    .string()
    .min(1)
    .refine((value) => cron.validate(value), "must be a valid cron expression")
    .default("*/10 * * * *"),
  MAX_ENRICH_PER_DAY: positiveInt(10),
  CLEANUP_BATCH_SIZE: positiveInt(500),
  NEW_LEAD_RETENTION_DAYS: positiveInt(45),
  SKIPPED_LEAD_RETENTION_DAYS: positiveInt(14),
  SEEN_RETENTION_DAYS: positiveInt(14),
  USAGE_RETENTION_DAYS: positiveInt(60),
  DB_SIZE_LIMIT_MB: positiveInt(450),
  FEED_FAILURE_ALERT_THRESHOLD: positiveInt(3),
  PORT: positiveInt(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type AppConfig = z.infer<typeof envSchema>;

export function parseEnv(input: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}
