import { z } from "zod";
import cron from "node-cron";
import { DEFAULT_FEEDS } from "./constants.js";

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const optionalApiKey = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);
const optionalContactEmail = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().email().optional(),
);
const optionalUrlList = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? value : undefined),
  z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((url) => url.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().url("must contain valid URLs")).min(1))
    .optional(),
);
const booleanFlag = z.preprocess(
  (value) => (typeof value === "string" ? value.toLowerCase() === "true" : value),
  z.boolean().default(true),
);
const disabledByDefaultFlag = z.preprocess(
  (value) => (typeof value === "string" ? value.toLowerCase() === "true" : value),
  z.boolean().default(false),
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
    APOLLO_API_KEY: optionalApiKey,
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
    SEC_ENABLED: disabledByDefaultFlag,
    SEC_CONTACT_EMAIL: optionalContactEmail,
    DEFI_LLAMA_ENABLED: booleanFlag,
    CAREERS_URLS: optionalUrlList,
    SOURCE_REQUEST_TIMEOUT_MS: positiveInt(15_000),
    SOURCE_MIN_INTERVAL_MS: positiveInt(1_000),
    SOURCE_MAX_CONCURRENT: positiveInt(3),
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
  .superRefine(({ SEC_ENABLED, SEC_CONTACT_EMAIL }, context) => {
    if (SEC_ENABLED && !SEC_CONTACT_EMAIL) {
      context.addIssue({
        code: "custom",
        path: ["SEC_CONTACT_EMAIL"],
        message: "is required when SEC_ENABLED is true; SEC requests identify this contact",
      });
    }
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
