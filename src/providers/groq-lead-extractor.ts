import type { FeedItem } from "../core/types.js";
import { parseExtractorJson } from "../core/extractor-normalization.js";
import { fetchWithRetry } from "../lib/http.js";
import type { LeadExtractor } from "./interfaces.js";
import { EXTRACTOR_SYSTEM_PROMPT, formatArticle } from "./extractor-prompt.js";

interface GroqResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string };
}

export class GroqLeadExtractor implements LeadExtractor {
  constructor(private readonly config: { GROQ_API_KEY: string; GROQ_MODEL: string }) {}

  async extract(item: FeedItem) {
    const response = await fetchWithRetry("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.config.GROQ_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.GROQ_MODEL,
        messages: [
          { role: "system", content: EXTRACTOR_SYSTEM_PROMPT },
          { role: "user", content: formatArticle(item) },
        ],
        response_format: { type: "json_object" },
        temperature: 0,
        max_completion_tokens: 700,
      }),
      timeoutMs: 20_000,
      attempts: 2,
      retry429: false,
    });

    const data = await readResponse(response);
    if (!response.ok) {
      throw new Error(`Groq HTTP ${response.status}: ${getErrorMessage(data) ?? "request failed"}`);
    }

    const payload = data as GroqResponse;
    const text = payload.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("Groq returned no completion text");
    return parseExtractorJson(text);
  }
}

async function readResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(`Groq returned a non-JSON response (HTTP ${response.status})`);
  }
}

function getErrorMessage(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null || !("error" in data)) return undefined;
  const error = data.error;
  if (typeof error !== "object" || error === null || !("message" in error)) return undefined;
  return typeof error.message === "string" ? error.message : undefined;
}
