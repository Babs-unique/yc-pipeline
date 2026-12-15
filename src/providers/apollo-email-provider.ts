import { resolveMx } from "node:dns/promises";
import type { AppConfig } from "../config/env.js";
import type { Contact, EmailStatus, ExtractedLead } from "../core/types.js";
import type { EnrichmentStore } from "../db/ports.js";
import { fetchWithRetry } from "../lib/http.js";
import type { EmailProvider } from "./interfaces.js";
import {
  ApolloAccessError,
  ApolloRateLimitError,
  enrichWithApollo,
  type ApolloOperations,
  type ApolloPersonMatch,
  type PatternFallback,
} from "./apollo-enrichment.js";

interface ApolloErrorDetails {
  code?: string;
  message?: string;
  suggestions?: Array<{ retry_after_seconds?: number }>;
}

interface ApolloErrorResponse {
  error_details?: ApolloErrorDetails;
}

interface ApolloPersonResponse {
  person?: {
    email?: string | null;
    email_status?: string | null;
    name?: string | null;
    title?: string | null;
    organization?: { primary_domain?: string | null } | null;
  } | null;
}

interface Logger {
  warn(fields: object, message: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function emailStatus(status: string | null | undefined): EmailStatus {
  switch (status?.toLowerCase()) {
    case "verified":
      return "valid";
    case "unverified":
    case "likely to engage":
    case "unavailable":
    default:
      return "unknown";
  }
}

function retryAfterSeconds(response: Response, body: unknown): number {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
    const dateDelay = Date.parse(header) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.ceil(dateDelay / 1000);
  }
  if (isRecord(body) && isRecord(body.error_details)) {
    const suggestions = body.error_details.suggestions;
    if (Array.isArray(suggestions)) {
      for (const suggestion of suggestions) {
        if (
          isRecord(suggestion) &&
          typeof suggestion.retry_after_seconds === "number" &&
          suggestion.retry_after_seconds > 0
        ) {
          return Math.ceil(suggestion.retry_after_seconds);
        }
      }
    }
  }
  return 60;
}

class ApolloApi implements ApolloOperations {
  constructor(
    private readonly apiKey: string,
    private readonly logger: Logger,
  ) {}

  async enrichPerson(
    founderName: string,
    company: string,
    domain: string | null,
  ): Promise<ApolloPersonMatch | null> {
    const params = new URLSearchParams({
      name: founderName.trim(),
      reveal_personal_emails: "false",
      reveal_phone_number: "false",
    });
    if (domain) params.set("domain", domain);
    else params.set("organization_name", company);

    const response = await fetchWithRetry(
      `https://api.apollo.io/api/v1/people/match?${params.toString()}`,
      {
        method: "POST",
        headers: {
          "x-api-key": this.apiKey,
          "Content-Type": "application/json",
          accept: "application/json",
          "Cache-Control": "no-cache",
        },
        timeoutMs: 15_000,
        attempts: 3,
        retry429: false,
      },
    );

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error(`Apollo returned a non-JSON response (HTTP ${response.status})`);
    }

    if (response.status === 429) {
      throw new ApolloRateLimitError(retryAfterSeconds(response, body));
    }
    if (response.status === 403) {
      this.logger.warn(
        {
          status: response.status,
          code:
            isRecord(body) && isRecord(body.error_details) ? body.error_details.code : undefined,
        },
        "Apollo rejected the people enrichment request",
      );
      throw new ApolloAccessError(response.status);
    }
    if (!response.ok) {
      const error = body as ApolloErrorResponse;
      const code = error.error_details?.code;
      this.logger.warn(
        { status: response.status, code },
        "Apollo people enrichment request failed",
      );
      throw new Error(
        `Apollo people enrichment failed (HTTP ${response.status}${code ? `, ${code}` : ""})`,
      );
    }
    if (!isRecord(body)) throw new Error("Apollo returned an invalid people enrichment response");
    const result = body as ApolloPersonResponse;
    const person = result.person;
    if (!person) return null;

    return {
      email: typeof person.email === "string" && person.email.trim() ? person.email.trim() : null,
      emailStatus: emailStatus(person.email_status),
      name: typeof person.name === "string" ? person.name : null,
      title: typeof person.title === "string" ? person.title : null,
      domain:
        typeof person.organization?.primary_domain === "string"
          ? person.organization.primary_domain
          : null,
    };
  }
}

class DnsPatternFallback implements PatternFallback {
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

export class ApolloEmailProvider implements EmailProvider {
  private readonly apollo: ApolloApi | null;
  private readonly fallback = new DnsPatternFallback();

  constructor(
    private readonly config: Pick<AppConfig, "APOLLO_API_KEY" | "MAX_APOLLO_LOOKUPS_PER_DAY">,
    private readonly repository: EnrichmentStore,
    private readonly logger: Logger,
  ) {
    this.apollo = config.APOLLO_API_KEY ? new ApolloApi(config.APOLLO_API_KEY, logger) : null;
  }

  async enrich(lead: ExtractedLead) {
    return enrichWithApollo(
      lead,
      this.apollo,
      {
        reserve: () => this.repository.reserveApolloRequest(this.config.MAX_APOLLO_LOOKUPS_PER_DAY),
        deferFor: (seconds) => this.repository.deferApolloUntil(seconds),
      },
      this.fallback,
      this.logger,
    );
  }
}
