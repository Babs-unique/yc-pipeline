import { resolveMx } from "node:dns/promises";
import type { AppConfig } from "../config/env.js";
import type { Contact, ExtractedLead } from "../core/types.js";
import type { EnrichmentStore } from "../db/ports.js";
import { fetchWithRetry } from "../lib/http.js";
import type { EmailProvider } from "./interfaces.js";
import {
  enrichWithFallback,
  HunterRateLimitError,
  type HunterOperations,
  type HunterSearchResult,
} from "./enrichment-strategy.js";

interface HunterFinderData {
  email?: string;
  domain?: string;
  score?: number;
}

interface HunterSearchData {
  domain?: string;
  emails?: Array<{
    value: string;
    first_name?: string;
    last_name?: string;
    position?: string;
    confidence?: number;
    verification?: { status?: string };
  }>;
}

interface HunterPayload<T> {
  data?: T;
  errors?: Array<{ details?: string }>;
}

interface Logger {
  warn(fields: object, message: string): void;
}

class HunterApi implements HunterOperations {
  constructor(
    private readonly apiKey: string,
    private readonly logger: Logger,
  ) {}

  private async request<T>(path: string, params: Record<string, string>): Promise<T | null> {
    const url = new URL(`https://api.hunter.io/v2/${path}`);
    for (const [key, value] of Object.entries({ ...params, api_key: this.apiKey })) {
      url.searchParams.set(key, value);
    }
    const response = await fetchWithRetry(url, {
      timeoutMs: 10_000,
      attempts: 2,
      retry429: false,
    });
    if (response.status === 429) throw new HunterRateLimitError();
    if (response.status === 403) {
      this.logger.warn({ status: response.status, path }, "Hunter denied the request");
      return null;
    }
    if (!response.ok) throw new Error(`Hunter HTTP ${response.status}`);
    const payload = (await response.json()) as HunterPayload<T>;
    return payload.data ?? null;
  }

  async find(target: string, first: string, last: string) {
    const params =
      target.includes(".") && !target.includes(" ") ? { domain: target } : { company: target };
    const data = await this.request<HunterFinderData>("email-finder", {
      ...params,
      first_name: first,
      last_name: last,
    });
    return {
      email: data?.email ?? null,
      domain: data?.domain ?? null,
      score: data?.score ?? null,
    };
  }

  async verify(email: string): Promise<Contact["status"]> {
    const data = await this.request<{ status?: string }>("email-verifier", { email });
    const status = data?.status;
    return status === "valid" ||
      status === "accept_all" ||
      status === "webmail" ||
      status === "invalid"
      ? status
      : "unknown";
  }

  async search(target: string): Promise<HunterSearchResult | null> {
    const params =
      target.includes(".") && !target.includes(" ") ? { domain: target } : { company: target };
    const data = await this.request<HunterSearchData>("domain-search", {
      ...params,
      department: "executive",
      limit: "3",
    });
    if (!data) return null;
    return {
      domain: data.domain ?? null,
      contacts: (data.emails ?? []).map((entry) => ({
        name: [entry.first_name, entry.last_name].filter(Boolean).join(" "),
        title: entry.position ?? null,
        email: entry.value,
        status: (entry.verification?.status === "valid" ||
        entry.verification?.status === "accept_all" ||
        entry.verification?.status === "webmail" ||
        entry.verification?.status === "invalid"
          ? entry.verification.status
          : "unknown") as Contact["status"],
        score: entry.confidence ?? null,
        source: "hunter-search" as const,
      })),
    };
  }
}

class DnsPatternFallback {
  async guess(domain: string, founderName: string): Promise<Contact[]> {
    try {
      if (!(await resolveMx(domain)).length) return [];
    } catch {
      return [];
    }
    const parts = founderName.trim().split(/\s+/);
    const first = parts[0]?.toLowerCase();
    const last = parts.length > 1 ? parts.at(-1)?.toLowerCase() : undefined;
    if (!first) return [];
    const addresses = [`${first}@${domain}`];
    if (last) addresses.push(`${first}.${last}@${domain}`, `${first[0]}${last}@${domain}`);
    return addresses.map((email) => ({
      name: founderName,
      title: null,
      email,
      status: "guess",
      score: null,
      source: "pattern",
    }));
  }
}

export class HunterEmailProvider implements EmailProvider {
  private readonly hunter: HunterApi | null;
  private readonly fallback = new DnsPatternFallback();

  constructor(
    private readonly config: Pick<AppConfig, "HUNTER_API_KEY" | "MAX_ENRICH_PER_DAY">,
    private readonly repository: EnrichmentStore,
    private readonly logger: Logger,
  ) {
    this.hunter = config.HUNTER_API_KEY ? new HunterApi(config.HUNTER_API_KEY, logger) : null;
  }

  async enrich(lead: ExtractedLead) {
    return enrichWithFallback(
      lead,
      this.hunter,
      {
        reserve: () => this.repository.reserveHunterCredit(this.config.MAX_ENRICH_PER_DAY),
        blockForToday: async () => {
          this.logger.warn({}, "Hunter returned HTTP 429; Hunter is paused for the UTC day");
          await this.repository.blockHunterForToday();
        },
      },
      this.fallback,
    );
  }
}
