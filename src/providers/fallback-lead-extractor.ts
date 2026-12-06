import type { AppConfig } from "../config/env.js";
import type { FeedItem } from "../core/types.js";
import type { LeadExtractor } from "./interfaces.js";
import { GeminiLeadExtractor } from "./gemini-lead-extractor.js";
import { GroqLeadExtractor } from "./groq-lead-extractor.js";

interface NamedExtractor {
  name: string;
  extractor: LeadExtractor;
}

interface Logger {
  warn(fields: object, message: string): void;
}

export class FallbackLeadExtractor implements LeadExtractor {
  constructor(
    private readonly providers: NamedExtractor[],
    private readonly logger: Logger,
  ) {
    if (providers.length === 0) {
      throw new Error("At least one lead extraction provider must be configured");
    }
  }

  async extract(item: FeedItem) {
    const failures: Error[] = [];

    for (const [index, provider] of this.providers.entries()) {
      try {
        const result = await provider.extractor.extract(item);
        if (index > 0) {
          this.logger.warn(
            { provider: provider.name },
            "Lead extraction succeeded using fallback provider",
          );
        }
        return result;
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        failures.push(failure);
        this.logger.warn(
          { provider: provider.name, err: failure },
          "Lead extraction provider failed",
        );
      }
    }

    throw new AggregateError(failures, "All configured lead extraction providers failed");
  }
}

export function createLeadExtractor(config: AppConfig, logger: Logger): LeadExtractor {
  const gemini = config.GEMINI_API_KEY
    ? new GeminiLeadExtractor({
        GEMINI_API_KEY: config.GEMINI_API_KEY,
        GEMINI_MODEL: config.GEMINI_MODEL,
      })
    : undefined;
  const groq = config.GROQ_API_KEY
    ? new GroqLeadExtractor({
        GROQ_API_KEY: config.GROQ_API_KEY,
        GROQ_MODEL: config.GROQ_MODEL,
      })
    : undefined;
  const ordered = config.LEAD_EXTRACTOR_PRIMARY === "gemini" ? [gemini, groq] : [groq, gemini];

  return new FallbackLeadExtractor(
    ordered
      .filter((provider): provider is NonNullable<typeof provider> => provider !== undefined)
      .map((provider) => ({
        name: provider instanceof GeminiLeadExtractor ? "Gemini" : "Groq",
        extractor: provider,
      })),
    logger,
  );
}
