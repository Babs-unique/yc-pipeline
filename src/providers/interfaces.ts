import type { ExtractedLead, FeedDocument, FeedItem, LeadNotification } from "../core/types.js";

export interface FeedSource {
  fetch(url: string): Promise<FeedDocument>;
}

export interface LeadExtractor {
  extract(item: FeedItem): Promise<ExtractedLead>;
}

export interface EmailProvider {
  enrich(
    lead: ExtractedLead,
  ): Promise<{ domain: string | null; contacts: LeadNotification["contacts"] }>;
}

export interface Notifier {
  sendLead(lead: LeadNotification): Promise<void>;
  sendAlert(text: string): Promise<void>;
}
