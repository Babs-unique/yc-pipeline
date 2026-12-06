import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtractedLead, FeedItem } from "../src/core/types.js";
import { FallbackLeadExtractor } from "../src/providers/fallback-lead-extractor.js";
import { GeminiLeadExtractor } from "../src/providers/gemini-lead-extractor.js";
import { GroqLeadExtractor } from "../src/providers/groq-lead-extractor.js";
import type { LeadExtractor } from "../src/providers/interfaces.js";

const article: FeedItem = {
  title: "Acme raises seed round",
  content: "<p>Jane Doe founded Acme.</p>",
};

const jsonLead = JSON.stringify({
  is_seed_round: true,
  company: "Acme",
  founders: [{ name: "Jane Doe", title: "Founder" }],
});

const extractedLead: ExtractedLead = {
  isSeedRound: true,
  company: "Acme",
  domain: null,
  amount: null,
  roundType: null,
  investors: [],
  founders: [{ name: "Jane Doe", title: "Founder" }],
  whatItDoes: null,
  hiringSignal: null,
  remoteFriendly: null,
  techHints: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Gemini lead extractor", () => {
  it("uses the Gemini generateContent JSON endpoint and API-key header", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: jsonLead }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const extractor = new GeminiLeadExtractor({
      GEMINI_API_KEY: "test-gemini-key",
      GEMINI_MODEL: "gemini-test",
    });

    const result = await extractor.extract(article);

    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as {
      generationConfig: { responseMimeType: string };
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(new URL(url).pathname).toBe("/v1beta/models/gemini-test:generateContent");
    expect(new Headers(options.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    expect(requestBody.generationConfig.responseMimeType).toBe("application/json");
    expect(requestBody.contents[0]?.parts[0]?.text).toContain("Jane Doe founded Acme.");
    expect(result.company).toBe("Acme");
  });
});

describe("Groq lead extractor", () => {
  it("uses the official chat completions JSON-object API", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: jsonLead } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const extractor = new GroqLeadExtractor({
      GROQ_API_KEY: "test-groq-key",
      GROQ_MODEL: "openai/gpt-oss-20b",
    });

    const result = await extractor.extract(article);

    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const requestBody = JSON.parse(String(options.body)) as {
      model: string;
      response_format: { type: string };
    };
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-groq-key");
    expect(requestBody.model).toBe("openai/gpt-oss-20b");
    expect(requestBody.response_format.type).toBe("json_object");
    expect(result.company).toBe("Acme");
  });
});

describe("lead extractor fallback", () => {
  it("falls back to the next provider when the preferred provider fails", async () => {
    const preferred: LeadExtractor = {
      extract: vi.fn(async () => {
        throw new Error("Gemini quota exhausted");
      }),
    };
    const backup: LeadExtractor = { extract: vi.fn(async () => extractedLead) };
    const logger = { warn: vi.fn() };
    const extractor = new FallbackLeadExtractor(
      [
        { name: "Gemini", extractor: preferred },
        { name: "Groq", extractor: backup },
      ],
      logger,
    );

    await expect(extractor.extract(article)).resolves.toEqual(extractedLead);
    expect(preferred.extract).toHaveBeenCalledOnce();
    expect(backup.extract).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it("reports all provider failures when no fallback succeeds", async () => {
    const providers = ["Gemini", "Groq"].map((name) => ({
      name,
      extractor: {
        extract: vi.fn(async () => {
          throw new Error(`${name} unavailable`);
        }),
      },
    }));
    const extractor = new FallbackLeadExtractor(providers, { warn: vi.fn() });

    await expect(extractor.extract(article)).rejects.toThrow(
      "All configured lead extraction providers failed",
    );
  });
});
