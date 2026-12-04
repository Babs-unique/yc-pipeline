import Parser from "rss-parser";
import { DEFAULT_FEED_TIMEOUT_MS, DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument } from "../core/types.js";
import type { FeedSource } from "./interfaces.js";
import { fetchWithRetry } from "../lib/http.js";

export class RssFeedSource implements FeedSource {
  private readonly parser = new Parser();

  async fetch(url: string): Promise<FeedDocument> {
    const response = await fetchWithRetry(url, {
      headers: { "User-Agent": "seedwatch/1.0 (+RSS monitor)" },
      timeoutMs: DEFAULT_FEED_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
    const parsed = await this.parser.parseString(await response.text());
    return {
      title: parsed.title ?? url,
      items: (parsed.items ?? []).map((item) => {
        const normalized: FeedDocument["items"][number] = {};
        if (typeof item.title === "string") normalized.title = item.title;
        if (typeof item.link === "string") normalized.link = item.link;
        if (typeof item.content === "string") normalized.content = item.content;
        if (typeof item.contentSnippet === "string")
          normalized.contentSnippet = item.contentSnippet;
        const encoded: unknown = item["content:encoded"];
        if (typeof encoded === "string") normalized["content:encoded"] = encoded;
        return normalized;
      }),
    };
  }
}
