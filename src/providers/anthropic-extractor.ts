import type { AppConfig } from "../config/env.js";
import type { FeedItem } from "../core/types.js";
import { parseExtractorJson } from "../core/extractor-normalization.js";
import { fetchWithRetry } from "../lib/http.js";
import type { LeadExtractor } from "./interfaces.js";

const SYSTEM_PROMPT = `Extract startup funding facts from this article.
Return only a JSON object. Use null when unknown and never guess.
The object must contain: is_seed_round (boolean; only seed, pre-seed, or seed extension),
company (string|null), domain (string|null; only if explicit), amount (string|null),
round_type (string|null), investors (string[]), founders ({name:string,title:string|null}[]),
what_it_does (string|null, at most 15 words), hiring_signal (string|null),
remote_friendly (boolean|null), tech_hints (string[]).`;

function stripMarkup(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

interface AnthropicResponse {
  content?: Array<{ type: string; text?: string }>;
  error?: { message?: string };
}

export class AnthropicLeadExtractor implements LeadExtractor {
  constructor(private readonly config: Pick<AppConfig, "ANTHROPIC_API_KEY" | "ANTHROPIC_MODEL">) {}

  async extract(item: FeedItem) {
    const body = stripMarkup(
      item["content:encoded"] ?? item.content ?? item.contentSnippet ?? "",
    ).slice(0, 6000);
    const response = await fetchWithRetry("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": this.config.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.ANTHROPIC_MODEL,
        max_tokens: 700,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: `Title: ${item.title ?? ""}\n\nText: ${body}` }],
      }),
      timeoutMs: 20_000,
      attempts: 2,
    });
    const data = (await response.json()) as AnthropicResponse;
    if (!response.ok) {
      throw new Error(
        `Anthropic HTTP ${response.status}: ${data.error?.message ?? "request failed"}`,
      );
    }
    const text = (data.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("")
      .trim();
    return parseExtractorJson(text);
  }
}
