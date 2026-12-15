import type { FeedItem } from "../core/types.js";
import { scoreSeedNews } from "../core/seed-filter.js";
import type { LeadProcessingStore } from "../db/ports.js";
import type { EmailProvider, LeadExtractor, Notifier } from "../providers/interfaces.js";
import { createHash } from "node:crypto";

export async function processArticle(
  item: FeedItem,
  sourceName: string,
  dependencies: {
    extractor: LeadExtractor;
    emailProvider: EmailProvider;
    repository: LeadProcessingStore;
    notifier: Notifier;
  },
): Promise<boolean> {
  const sourceUrl = item.link;
  if (!sourceUrl) return false;
  const lead = await dependencies.extractor.extract(item);
  if (!lead.isSeedRound || !lead.company) {
    await dependencies.repository.markSeen(sourceUrl, sourceName);
    return false;
  }
  const enriched = await dependencies.emailProvider.enrich(lead);
  const saved = await dependencies.repository.saveLead({
    kind: "funding",
    batch: null,
    lead: { ...lead, domain: enriched.domain ?? lead.domain },
    contacts: enriched.contacts,
    sourceUrl,
    sourceName,
    score: scoreSeedNews(item),
    provenance: {
      provider: sourceName,
      externalId: sourceUrl,
      contentHash: createHash("sha256").update(`funding:${sourceUrl}`).digest("hex"),
      payload: item,
    },
  });
  await dependencies.repository.markSeen(sourceUrl, sourceName);
  if (!saved.notification) return false;
  await dependencies.notifier.sendLead(saved.notification);
  return true;
}
