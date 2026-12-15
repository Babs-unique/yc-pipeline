import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import { DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument, NormalizedDiscovery } from "../core/types.js";
import { fetchWithRetry } from "../lib/http.js";
import type { FeedSourceAdapter } from "./interfaces.js";

export const SEC_FORM_D_URL = "https://efts.sec.gov/LATEST/search-index?forms=D&from=0&size=100";

const secHitSchema = z.object({
  _id: z.string().optional(),
  _source: z
    .object({
      ciks: z.array(z.string()).optional(),
      display_names: z.array(z.string()).optional(),
      file_date: z.string().optional(),
      filed_at: z.string().optional(),
      form: z.string().optional(),
      biz_locations: z.array(z.string()).optional(),
      biz_states: z.array(z.string()).optional(),
      s3: z.object({ name: z.string().optional() }).optional(),
    })
    .optional(),
});

const secResponseSchema = z.object({
  hits: z
    .object({
      hits: z.array(secHitSchema).optional(),
    })
    .optional(),
});

export class SecEdgarSource implements FeedSourceAdapter {
  constructor(
    private readonly config: Pick<AppConfig, "SEC_USER_AGENT" | "SOURCE_REQUEST_TIMEOUT_MS">,
  ) {}

  supports(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && parsed.hostname === "efts.sec.gov";
    } catch {
      return false;
    }
  }

  async fetch(url: string): Promise<FeedDocument> {
    const response = await fetchWithRetry(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": this.config.SEC_USER_AGENT,
      },
      timeoutMs: this.config.SOURCE_REQUEST_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (response.status === 403) {
      throw new Error("SEC EDGAR returned HTTP 403: verify the registered User-Agent contact");
    }
    if (!response.ok) throw new Error(`SEC EDGAR returned HTTP ${response.status}`);

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error("SEC EDGAR returned invalid JSON");
    }
    const parsed = secResponseSchema.safeParse(data);
    if (!parsed.success)
      throw new Error(`SEC EDGAR returned invalid response: ${parsed.error.message}`);

    const normalized: NormalizedDiscovery[] = (parsed.data.hits?.hits ?? []).flatMap(
      (hit): NormalizedDiscovery[] => {
        const source = hit._source;
        const name = source?.display_names?.[0]?.trim();
        if (!name) return [];
        const accession = hit._id ?? source?.s3?.name?.split("/").at(-1) ?? "";
        const location = source?.biz_locations?.[0] ?? source?.biz_states?.[0] ?? null;
        const dateText = source?.filed_at ?? source?.file_date;
        const announcedAt = dateText ? new Date(dateText) : null;
        const filingUrl = accession
          ? `https://www.sec.gov/Archives/edgar/data/${source?.ciks?.[0] ?? ""}/${encodeURIComponent(accession)}`
          : "https://www.sec.gov/edgar/search/";
        return [
          {
            kind: "sec_filing" as const,
            name,
            domain: null,
            website: null,
            description:
              "SEC Form D filing; filing is a supporting signal and is not confirmed funding.",
            industry: null,
            location,
            externalId: accession || `${name}-${dateText ?? "unknown"}`,
            sourceUrl: filingUrl,
            sourceName: "SEC EDGAR",
            tags: ["sec", "form-d"],
            announcedAt: announcedAt && !Number.isNaN(announcedAt.getTime()) ? announcedAt : null,
            remote: null,
            jobTitle: null,
            confirmed: false,
          },
        ];
      },
    );

    return { title: "SEC EDGAR Form D", items: [], normalized };
  }
}
