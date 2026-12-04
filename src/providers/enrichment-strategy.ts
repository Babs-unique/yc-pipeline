import type { Contact, ExtractedLead } from "../core/types.js";

export interface HunterFinderResult {
  email: string | null;
  domain: string | null;
  score: number | null;
}

export interface HunterSearchResult {
  domain: string | null;
  contacts: Contact[];
}

export interface HunterOperations {
  find(domainOrCompany: string, first: string, last: string): Promise<HunterFinderResult | null>;
  verify(email: string): Promise<Contact["status"]>;
  search(domainOrCompany: string): Promise<HunterSearchResult | null>;
}

export interface HunterBudget {
  reserve(): Promise<boolean>;
  blockForToday(): Promise<void>;
}

export interface PatternFallback {
  guess(domain: string, founderName: string): Promise<Contact[]>;
}

export interface EnrichmentResult {
  domain: string | null;
  contacts: Contact[];
}

export class HunterRateLimitError extends Error {
  constructor() {
    super("Hunter returned HTTP 429");
    this.name = "HunterRateLimitError";
  }
}

function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/);
  return { first: parts[0] ?? "", last: parts.length > 1 ? (parts.at(-1) ?? "") : "" };
}

export async function enrichWithFallback(
  lead: ExtractedLead,
  hunter: HunterOperations | null,
  budget: HunterBudget,
  fallback: PatternFallback,
): Promise<EnrichmentResult> {
  let domain = lead.domain;
  const contacts: Contact[] = [];
  const target = domain ?? lead.company;
  if (!target) return { domain, contacts };

  let hunterStopped = false;
  if (hunter) {
    for (const founder of lead.founders.slice(0, 3)) {
      const { first, last } = splitName(founder.name);
      if (!first || !last || !(await budget.reserve())) continue;
      try {
        const found = await hunter.find(target, first, last);
        if (!found?.email) continue;
        domain ??= found.domain;
        if (!(await budget.reserve())) break;
        const status = await hunter.verify(found.email);
        contacts.push({
          name: founder.name,
          title: founder.title,
          email: found.email,
          status,
          score: found.score,
          source: "hunter-finder",
        });
      } catch (error) {
        if (!(error instanceof HunterRateLimitError)) throw error;
        await budget.blockForToday();
        hunterStopped = true;
        break;
      }
    }

    if (!hunterStopped && !contacts.length && (await budget.reserve())) {
      try {
        const found = await hunter.search(domain ?? target);
        if (found) {
          domain ??= found.domain;
          contacts.push(...found.contacts);
        }
      } catch (error) {
        if (!(error instanceof HunterRateLimitError)) throw error;
        await budget.blockForToday();
        hunterStopped = true;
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
