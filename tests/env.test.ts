import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { DEFAULT_FEEDS } from "../src/config/constants.js";

const requiredEnv: NodeJS.ProcessEnv = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/seedwatch",
  DIRECT_URL: "postgresql://user:pass@localhost:5432/seedwatch",
  APOLLO_API_KEY: "test-apollo-key",
  TELEGRAM_BOT_TOKEN: "test-telegram-token",
  TELEGRAM_ALLOWED_CHAT_IDS: "12345",
};

describe("LLM environment configuration", () => {
  it("uses the researched default feed sources", () => {
    const config = parseEnv({ ...requiredEnv, GEMINI_API_KEY: "test-gemini-key" });

    expect(config.FEED_URLS).toEqual(DEFAULT_FEEDS);
  });

  it("accepts a custom comma-separated feed list", () => {
    const config = parseEnv({
      ...requiredEnv,
      GEMINI_API_KEY: "test-gemini-key",
      FEED_URLS: "https://example.com/a.xml, https://example.com/b.xml",
    });

    expect(config.FEED_URLS).toEqual(["https://example.com/a.xml", "https://example.com/b.xml"]);
  });

  it("rejects an empty custom feed list", () => {
    expect(() =>
      parseEnv({
        ...requiredEnv,
        GEMINI_API_KEY: "test-gemini-key",
        FEED_URLS: "",
      }),
    ).toThrow("Invalid environment configuration");
  });

  it("allows Gemini without an Anthropic key and supplies its model default", () => {
    const config = parseEnv({ ...requiredEnv, GEMINI_API_KEY: "test-gemini-key" });

    expect(config.GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(config.LEAD_EXTRACTOR_PRIMARY).toBe("gemini");
  });

  it("allows Groq as the only configured extractor", () => {
    const config = parseEnv({ ...requiredEnv, GROQ_API_KEY: "test-groq-key" });

    expect(config.GROQ_MODEL).toBe("openai/gpt-oss-20b");
    expect(config.GROQ_API_KEY).toBe("test-groq-key");
  });

  it("requires at least one Gemini or Groq API key", () => {
    expect(() => parseEnv(requiredEnv)).toThrow(
      "Configure at least one of GEMINI_API_KEY or GROQ_API_KEY",
    );
  });

  it("keeps SEC disabled without a contact address and requires one when enabled", () => {
    const config = parseEnv({ ...requiredEnv, GEMINI_API_KEY: "test-gemini-key" });
    expect(config.SEC_ENABLED).toBe(false);

    expect(() =>
      parseEnv({
        ...requiredEnv,
        GEMINI_API_KEY: "test-gemini-key",
        SEC_ENABLED: "true",
      }),
    ).toThrow("SEC_CONTACT_EMAIL");

    expect(
      parseEnv({
        ...requiredEnv,
        GEMINI_API_KEY: "test-gemini-key",
        SEC_ENABLED: "true",
        SEC_CONTACT_EMAIL: "contact@example.com",
      }).SEC_CONTACT_EMAIL,
    ).toBe("contact@example.com");
  });
});
