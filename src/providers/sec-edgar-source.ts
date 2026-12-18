import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import { DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument, NormalizedDiscovery } from "../core/types.js";
import { fetchWithRetry } from "../lib/http.js";
import type { FeedSourceAdapter } from "./interfaces.js";

export const SEC_FORM_D_URL = "https://efts.sec.gov/LATEST/search-index?forms=D&from=0&size=10";

const secHitSchema = z.object({
  _source: z
    .object({
      adsh: z.string().optional(),
      accessionNumber: z.string().optional(),
      ciks: z.array(z.string()).optional(),
      display_names: z.array(z.string()).optional(),
      file_date: z.string().optional(),
      filed_at: z.string().optional(),
      form: z.string().optional(),
      biz_locations: z.array(z.string()).optional(),
      biz_states: z.array(z.string()).optional(),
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

const submissionsSchema = z.object({
  cik: z.union([z.string(), z.number()]),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()),
      form: z.array(z.string()),
      filingDate: z.array(z.string()),
      primaryDocument: z.array(z.string()),
    }),
  }),
});

export interface SecFilingUrls {
  filingDetailUrl: string;
  primaryDocumentUrl: string;
}

export function buildSecFilingUrls(
  cikValue: string | number,
  accessionNumber: string,
  primaryDocument: string,
): SecFilingUrls {
  const cikText = String(cikValue);
  if (!/^\d{1,10}$/.test(cikText)) throw new Error("SEC filing metadata has an invalid CIK");
  const cik = cikText.replace(/^0+/, "");
  if (!cik) throw new Error("SEC filing metadata has an invalid CIK");

  if (!/^\d{10}-\d{2}-\d{6}$/.test(accessionNumber)) {
    throw new Error("SEC filing metadata has an invalid accessionNumber");
  }
  const documentSegments = primaryDocument.split("/");
  if (
    !primaryDocument ||
    documentSegments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        /[\\?#]/.test(segment) ||
        segment.includes("\0"),
    )
  ) {
    throw new Error("SEC filing metadata has an invalid primaryDocument");
  }

  const accessionWithoutDashes = accessionNumber.replaceAll("-", "");
  const archivePath = `https://www.sec.gov/Archives/edgar/data/${cik}/${accessionWithoutDashes}`;
  return {
    filingDetailUrl: `${archivePath}/index.html`,
    primaryDocumentUrl: `${archivePath}/${documentSegments.map(encodeURIComponent).join("/")}`,
  };
}

interface SecLogger {
  warn(fields: object, message: string): void;
}

function responseHeaders(response: Response): Record<string, string> {
  return Object.fromEntries(
    [...response.headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie"),
  );
}

function validDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export class SecEdgarSource implements FeedSourceAdapter {
  private lastRequestAt = 0;
  private readonly userAgent: string;

  constructor(
    private readonly config: Pick<
      AppConfig,
      "SEC_CONTACT_EMAIL" | "SOURCE_REQUEST_TIMEOUT_MS" | "SOURCE_MIN_INTERVAL_MS"
    >,
    private readonly logger: SecLogger,
  ) {
    if (!config.SEC_CONTACT_EMAIL) {
      throw new Error("SEC_CONTACT_EMAIL is required to send SEC EDGAR requests");
    }
    this.userAgent = `YC-Pipeline/1.0 (${config.SEC_CONTACT_EMAIL})`;
  }

  supports(url: string): boolean {
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === "https:" &&
        (parsed.hostname === "efts.sec.gov" || parsed.hostname === "data.sec.gov")
      );
    } catch {
      return false;
    }
  }

  async fetch(url: string): Promise<FeedDocument> {
    const searchResponse = await this.request(url);
    const searchData = await this.readJson(searchResponse, "SEC EDGAR search");
    const parsedSearch = secResponseSchema.safeParse(searchData);
    if (!parsedSearch.success) {
      throw new Error(`SEC EDGAR returned invalid search response: ${parsedSearch.error.message}`);
    }

    const hits = parsedSearch.data.hits?.hits ?? [];
    const normalized: NormalizedDiscovery[] = [];
    for (const hit of hits) {
      const filing = hit._source;
      const name = filing?.display_names?.[0]?.trim();
      const cik = filing?.ciks?.[0];
      const accessionNumber = filing?.accessionNumber ?? filing?.adsh;
      if (!name || !cik || !accessionNumber) {
        this.logger.warn(
          { hasName: Boolean(name), hasCik: Boolean(cik), hasAccession: Boolean(accessionNumber) },
          "Skipping SEC filing with incomplete search metadata",
        );
        continue;
      }

      const submissionsUrl = `https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`;
      const submissionsResponse = await this.request(submissionsUrl);
      const submissionsData = await this.readJson(submissionsResponse, "SEC submissions");
      const parsedSubmissions = submissionsSchema.safeParse(submissionsData);
      if (!parsedSubmissions.success) {
        throw new Error(
          `SEC submissions returned invalid response for CIK ${cik}: ${parsedSubmissions.error.message}`,
        );
      }

      const recent = parsedSubmissions.data.filings.recent;
      const filingIndex = recent.accessionNumber.indexOf(accessionNumber);
      if (filingIndex < 0 || recent.form[filingIndex] !== "D") {
        this.logger.warn(
          { cik, accessionNumber },
          "SEC submissions metadata did not contain the matching Form D filing",
        );
        continue;
      }
      const primaryDocument = recent.primaryDocument[filingIndex];
      let urls: SecFilingUrls;
      try {
        urls = buildSecFilingUrls(cik, accessionNumber, primaryDocument ?? "");
      } catch (error) {
        this.logger.warn(
          { cik, accessionNumber, err: error instanceof Error ? error.message : String(error) },
          "Skipping SEC filing with malformed archive URL metadata",
        );
        continue;
      }

      const announcedAt =
        validDate(recent.filingDate[filingIndex]) ??
        validDate(filing.filed_at) ??
        validDate(filing.file_date);
      normalized.push({
        kind: "sec_filing",
        name,
        domain: null,
        website: null,
        description:
          "SEC Form D filing; filing is a supporting signal and is not confirmed funding.",
        industry: null,
        location: filing.biz_locations?.[0] ?? filing.biz_states?.[0] ?? null,
        externalId: accessionNumber,
        sourceUrl: urls.filingDetailUrl,
        filingDetailUrl: urls.filingDetailUrl,
        primaryDocumentUrl: urls.primaryDocumentUrl,
        sourceName: "SEC EDGAR",
        tags: ["sec", "form-d"],
        announcedAt,
        remote: null,
        jobTitle: null,
        confirmed: false,
      });
    }

    return { title: "SEC EDGAR Form D", items: [], normalized };
  }

  private async request(url: string): Promise<Response> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("SEC request URL is malformed");
    }
    if (!this.supports(parsedUrl.toString())) {
      throw new Error("SEC request URL must use efts.sec.gov or data.sec.gov over HTTPS");
    }

    const wait = this.config.SOURCE_MIN_INTERVAL_MS - (Date.now() - this.lastRequestAt);
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    this.lastRequestAt = Date.now();

    const response = await fetchWithRetry(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": this.userAgent,
      },
      timeoutMs: this.config.SOURCE_REQUEST_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (response.status === 403) {
      this.logger.warn(
        { status: response.status, url, headers: responseHeaders(response) },
        "SEC EDGAR denied the request; not retrying the forbidden response",
      );
      throw new Error(`SEC EDGAR returned HTTP 403 for ${parsedUrl.hostname}`);
    }
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      throw new Error(
        `SEC EDGAR returned HTTP ${response.status}${retryAfter ? ` (Retry-After: ${retryAfter})` : ""}`,
      );
    }
    return response;
  }

  private async readJson(response: Response, endpoint: string): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new Error(`${endpoint} returned invalid JSON`);
    }
  }
}
