import type { Contact, EmailStatus, ExtractedLead } from "../core/types.js";

export interface ApolloPersonMatch {
  email: string | null;
  emailStatus: EmailStatus;
  name: string | null;
  title: string | null;
  domain: string | null;
}

export interface ApolloOperations {
  enrichPerson(
    founderName: string,
    company: string,
    domain: string | null,
  ): Promise<ApolloPersonMatch | null>;
}

export interface ApolloBudget {
  reserve(): Promise<boolean>;
  deferFor(retryAfterSeconds: number): Promise<void>;
}

export interface PatternFallback {
  guess(domain: string, founderName: string): Promise<Contact[]>;
}

export interface EnrichmentResult {
  domain: string | null;
  contacts: Contact[];
}

export class ApolloRateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("Apollo rate limit exceeded");
    this.name = "ApolloRateLimitError";
  }
}

export class ApolloAccessError extends Error {
  constructor(readonly status: number) {
    super(`Apollo denied access with HTTP ${status}`);
    this.name = "ApolloAccessError";
  }
}

export async function enrichWithApollo(
  lead: ExtractedLead,
  apollo: ApolloOperations | null,
  budget: ApolloBudget,
  fallback: PatternFallback,
  logger: { warn(fields: object, message: string): void },
): Promise<EnrichmentResult> {
  let domain = lead.domain;
  const contacts: Contact[] = [];

  if (apollo && lead.company) {
    for (const founder of lead.founders.slice(0, 3)) {
      if (!founder.name.trim() || !(await budget.reserve())) break;
      try {
        const match = await apollo.enrichPerson(founder.name, lead.company, domain);
        if (!match) continue;
        domain ??= match.domain;
        if (!match.email) continue;
        contacts.push({
          name: match.name ?? founder.name,
          title: match.title ?? founder.title,
          email: match.email,
          status: match.emailStatus,
          score: null,
          source: "apollo-enrichment",
        });
      } catch (error) {
        if (error instanceof ApolloRateLimitError) {
          logger.warn(
            { retryAfterSeconds: error.retryAfterSeconds },
            "Apollo rate limit reached; pausing enrichment until retry window",
          );
          await budget.deferFor(error.retryAfterSeconds);
          break;
        }
        if (error instanceof ApolloAccessError) {
          logger.warn(
            { status: error.status },
            "Apollo key is not authorized for people enrichment; check its endpoint scope and plan",
          );
          break;
        }
        throw error;
      }
    }
  }

  if (!contacts.length && domain) {
    for (const founder of lead.founders.slice(0, 2)) {
      contacts.push(...(await fallback.guess(domain, founder.name)));
    }
  }
  return { domain, contacts };
}
