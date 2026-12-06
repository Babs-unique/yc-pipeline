import { z } from "zod";
import cron from "node-cron";
import { DEFAULT_FEEDS } from "./constants.js";

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const optionalApiKey = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const envSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    DIRECT_URL: z.string().url(),
    GEMINI_API_KEY: optionalApiKey,
    GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
    GROQ_API_KEY: optionalApiKey,
    GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-20b"),
    LEAD_EXTRACTOR_PRIMARY: z.enum(["gemini", "groq"]).default("gemini"),
    APOLLO_API_KEY: z.string().min(1),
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
    FEED_URLS: z
      .string()
      .default(DEFAULT_FEEDS.join(","))
      .transform((value) =>
        value
          .split(",")
          .map((url) => url.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().url("must be a valid feed URL")).min(1)),
    POLL_CRON: z
      .string()
      .min(1)
      .refine((value) => cron.validate(value), "must be a valid cron expression")
      .default("*/10 * * * *"),
    MAX_APOLLO_LOOKUPS_PER_DAY: positiveInt(10),
    CLEANUP_BATCH_SIZE: positiveInt(500),
    NEW_LEAD_RETENTION_DAYS: positiveInt(45),
    SKIPPED_LEAD_RETENTION_DAYS: positiveInt(14),
    SEEN_RETENTION_DAYS: positiveInt(14),
    USAGE_RETENTION_DAYS: positiveInt(60),
    DB_SIZE_LIMIT_MB: positiveInt(450),
    FEED_FAILURE_ALERT_THRESHOLD: positiveInt(3),
    PORT: positiveInt(3000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  })
  .refine(({ GEMINI_API_KEY, GROQ_API_KEY }) => Boolean(GEMINI_API_KEY || GROQ_API_KEY), {
    message: "Configure at least one of GEMINI_API_KEY or GROQ_API_KEY",
    path: ["GEMINI_API_KEY"],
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
