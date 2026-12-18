import type { LeadProcessingStore } from "../db/ports.js";
import type { NormalizedDiscovery } from "../core/types.js";
import type { Notifier } from "../providers/interfaces.js";
import { createHash } from "node:crypto";

export async function processNormalizedDiscovery(
  discovery: NormalizedDiscovery,
  dependencies: {
    repository: LeadProcessingStore;
    notifier: Notifier;
  },
): Promise<boolean> {
  if (!discovery.name.trim()) return false;
  const saved = await dependencies.repository.saveLead({
    kind: discovery.kind,
    batch: null,
    lead: {
      isSeedRound: false,
      company: discovery.name,
      domain: discovery.domain,
      website: discovery.website,
      industry: discovery.industry,
      location: discovery.location,
      providerId: `${discovery.sourceName}:${discovery.externalId}`,
      amount: null,
      roundType: null,
      investors: [],
      founders: [],
      whatItDoes: discovery.description,
      hiringSignal: discovery.confirmed ? "Verified public job opening" : null,
      remoteFriendly: discovery.remote,
      techHints: discovery.tags,
    },
    contacts: [],
    sourceUrl: discovery.sourceUrl,
    filingDetailUrl: discovery.filingDetailUrl ?? null,
    primaryDocumentUrl: discovery.primaryDocumentUrl ?? null,
    sourceName: discovery.sourceName,
    score: discovery.confirmed ? "✅" : "",
    provenance: {
      provider: discovery.sourceName,
      externalId: discovery.externalId,
      contentHash: createHash("sha256")
        .update(`${discovery.kind}:${discovery.externalId}:${discovery.sourceUrl}`)
        .digest("hex"),
      payload: discovery,
    },
  });
  await dependencies.repository.markSeen(discovery.sourceUrl, discovery.sourceName);
  if (!saved.notification) return false;
  await dependencies.notifier.sendLead(saved.notification);
  return true;
}
