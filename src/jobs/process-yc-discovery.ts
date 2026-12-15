import type { YcCompanyDiscovery } from "../core/types.js";
import { normalizeDomain } from "../core/dedupe.js";
import type { LeadProcessingStore } from "../db/ports.js";
import type { Notifier } from "../providers/interfaces.js";
import { createHash } from "node:crypto";

function companyDomain(website: string | null): string | null {
  if (!website) return null;
  try {
    return normalizeDomain(new URL(website).hostname);
  } catch {
    return null;
  }
}

export async function processYcDiscovery(
  discovery: YcCompanyDiscovery,
  sourceName: string,
  dependencies: {
    repository: LeadProcessingStore;
    notifier: Notifier;
  },
): Promise<boolean> {
  const saved = await dependencies.repository.saveLead({
    kind: "yc_company",
    batch: discovery.batch,
    lead: {
      isSeedRound: false,
      company: discovery.name,
      domain: companyDomain(discovery.website),
      amount: null,
      roundType: null,
      investors: [],
      founders: [],
      whatItDoes: discovery.oneLiner,
      hiringSignal: discovery.hiring ? "YC profile lists hiring" : null,
      remoteFriendly: discovery.regions.some((region) => /remote/i.test(region)),
      techHints: discovery.tags,
    },
    contacts: [],
    sourceUrl: discovery.url,
    sourceName,
    score: "",
    provenance: {
      provider: "yc-oss",
      externalId: discovery.url,
      contentHash: createHash("sha256").update(`yc_company:${discovery.url}`).digest("hex"),
      payload: discovery,
    },
  });
  await dependencies.repository.markSeen(discovery.url, sourceName);
  if (!saved.notification) return false;
  await dependencies.notifier.sendLead(saved.notification);
  return true;
}
