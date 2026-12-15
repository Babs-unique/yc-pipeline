import type { AppConfig } from "../config/env.js";
import { DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument, NormalizedDiscovery } from "../core/types.js";
import { fetchWithRetry } from "../lib/http.js";
import type { FeedSourceAdapter } from "./interfaces.js";

interface CareerJob {
  id: string;
  title: string;
  company: string;
  url: string;
  location: string | null;
  remote: boolean;
}

export class CareersSource implements FeedSourceAdapter {
  constructor(private readonly config: Pick<AppConfig, "SOURCE_REQUEST_TIMEOUT_MS">) {}

  supports(url: string): boolean {
    try {
      const parsed = new URL(url);
      return (
        parsed.hostname === "api.lever.co" ||
        parsed.hostname === "boards-api.greenhouse.io" ||
        parsed.hostname === "api.ashbyhq.com"
      );
    } catch {
      return false;
    }
  }

  async fetch(url: string): Promise<FeedDocument> {
    const response = await fetchWithRetry(url, {
      headers: { Accept: "application/json", "User-Agent": "YC-Pipeline/1.0" },
      timeoutMs: this.config.SOURCE_REQUEST_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (!response.ok) throw new Error(`Careers API returned HTTP ${response.status}`);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error("Careers API returned invalid JSON");
    }

    const jobs = this.parse(url, data);
    const normalized: NormalizedDiscovery[] = jobs.map((job) => ({
      kind: "hiring",
      name: job.company,
      domain: null,
      website: null,
      description: `Verified public careers opening: ${job.title}`,
      industry: null,
      location: job.location,
      externalId: job.id,
      sourceUrl: job.url,
      sourceName: new URL(url).hostname,
      tags: ["hiring", "verified-opening"],
      announcedAt: null,
      remote: job.remote,
      jobTitle: job.title,
      confirmed: true,
    }));
    return { title: "Public careers openings", items: [], normalized };
  }

  private parse(url: string, data: unknown): CareerJob[] {
    const parsed = new URL(url);
    if (parsed.hostname === "api.lever.co") {
      if (!Array.isArray(data)) return [];
      return data
        .filter(
          (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
        )
        .map((item) => {
          const categories = item.categories;
          const category =
            typeof categories === "object" && categories !== null
              ? (categories as Record<string, unknown>)
              : {};
          const hostedUrl = typeof item.hostedUrl === "string" ? item.hostedUrl : url;
          return {
            id: String(item.id ?? hostedUrl),
            title: typeof item.text === "string" ? item.text : "Unknown role",
            company: parsed.pathname.split("/").filter(Boolean).at(-2) ?? "Lever company",
            url: hostedUrl,
            location: typeof category.location === "string" ? category.location : null,
            remote: typeof category.location === "string" && /remote/i.test(category.location),
          };
        });
    }
    if (parsed.hostname === "boards-api.greenhouse.io") {
      if (
        typeof data !== "object" ||
        data === null ||
        !("jobs" in data) ||
        !Array.isArray(data.jobs)
      )
        return [];
      const company = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "Greenhouse company";
      return data.jobs
        .filter(
          (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
        )
        .map((item) => {
          const location =
            typeof item.location === "object" && item.location !== null && "name" in item.location
              ? String(item.location.name)
              : null;
          return {
            id: String(item.id ?? item.absolute_url ?? ""),
            title: typeof item.title === "string" ? item.title : "Unknown role",
            company,
            url: typeof item.absolute_url === "string" ? item.absolute_url : url,
            location,
            remote: Boolean(location && /remote/i.test(location)),
          };
        });
    }
    if (parsed.hostname === "api.ashbyhq.com") {
      if (
        typeof data !== "object" ||
        data === null ||
        !("jobs" in data) ||
        !Array.isArray(data.jobs)
      )
        return [];
      const company = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "Ashby company";
      return data.jobs
        .filter(
          (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
        )
        .map((item) => {
          const location = typeof item.location === "string" ? item.location : null;
          return {
            id: String(item.id ?? item.jobUrl ?? ""),
            title: typeof item.title === "string" ? item.title : "Unknown role",
            company,
            url: typeof item.jobUrl === "string" ? item.jobUrl : url,
            location,
            remote: Boolean(location && /remote/i.test(location)),
          };
        });
    }
    return [];
  }
}
