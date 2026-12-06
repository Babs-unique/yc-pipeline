import type { FeedItem } from "../core/types.js";
import { parseExtractorJson } from "../core/extractor-normalization.js";
import { fetchWithRetry } from "../lib/http.js";
import type { LeadExtractor } from "./interfaces.js";
import { EXTRACTOR_SYSTEM_PROMPT, formatArticle } from "./extractor-prompt.js";

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { message?: string };
}

export class GeminiLeadExtractor implements LeadExtractor {
  constructor(private readonly config: { GEMINI_API_KEY: string; GEMINI_MODEL: string }) {}

  async extract(item: FeedItem) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.config.GEMINI_MODEL)}:generateContent`;
    const response = await fetchWithRetry(endpoint, {
      method: "POST",
      headers: {
        "x-goog-api-key": this.config.GEMINI_API_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: EXTRACTOR_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: formatArticle(item) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0,
          maxOutputTokens: 700,
        },
      }),
      timeoutMs: 20_000,
      attempts: 2,
      retry429: false,
    });

    const data = await readResponse(response);
    if (!response.ok) {
      throw new Error(
        `Gemini HTTP ${response.status}: ${getErrorMessage(data) ?? "request failed"}`,
      );
    }

    const payload = data as GeminiResponse;
    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim();
    if (!text) throw new Error("Gemini returned no candidate text");
    return parseExtractorJson(text);
  }
}

async function readResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(`Gemini returned a non-JSON response (HTTP ${response.status})`);
  }
}

function getErrorMessage(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null || !("error" in data)) return undefined;
  const error = data.error;
  if (typeof error !== "object" || error === null || !("message" in error)) return undefined;
  return typeof error.message === "string" ? error.message : undefined;
}
