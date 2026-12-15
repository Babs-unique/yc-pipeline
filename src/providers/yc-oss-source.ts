import { z } from "zod";
import { DEFAULT_FEED_TIMEOUT_MS, DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument } from "../core/types.js";
import type { FeedSourceAdapter } from "./interfaces.js";
import { fetchWithRetry } from "../lib/http.js";

export const YC_CHANGES_URL = "https://yc-oss.github.io/api/changes/latest.json";

const companySchema = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  batch: z.string().trim().min(1),
  url: z.string().url().optional(),
  website: z.string().nullable().optional(),
  one_liner: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  isHiring: z.boolean().optional(),
  regions: z.array(z.string()).optional(),
});

const changesSchema = z.object({
  added: z.array(companySchema),
});

export class YcOssSource implements FeedSourceAdapter {
  supports(url: string): boolean {
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === "https:" &&
        parsed.hostname === "yc-oss.github.io" &&
        parsed.pathname === "/api/changes/latest.json"
      );
    } catch {
      return false;
    }
  }

  async fetch(url: string): Promise<FeedDocument> {
    const response = await fetchWithRetry(url, {
      headers: { Accept: "application/json", "User-Agent": "Seedwatch/1.0 (YC OSS API client)" },
      timeoutMs: DEFAULT_FEED_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (!response.ok) throw new Error(`YC OSS API returned HTTP ${response.status}`);

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error("YC OSS API returned invalid JSON");
    }

    const parsed = changesSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(`YC OSS API returned an invalid response: ${parsed.error.message}`);
    }

    return {
      title: "YC OSS API",
      items: [],
      discoveries: parsed.data.added.map((company) => ({
        name: company.name,
        batch: company.batch,
        url: company.url ?? `https://www.ycombinator.com/companies/${company.slug}`,
        website: company.website ?? null,
        oneLiner: company.one_liner ?? null,
        tags: company.tags ?? [],
        hiring: company.isHiring ?? false,
        regions: company.regions ?? [],
      })),
    };
  }
}
