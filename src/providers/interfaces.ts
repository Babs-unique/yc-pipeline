import type { ExtractedLead, FeedDocument, FeedItem, LeadNotification } from "../core/types.js";

export type SourceErrorClass =
  | "forbidden"
  | "unauthorized"
  | "rate_limited"
  | "timeout"
  | "server_error"
  | "invalid_response"
  | "network"
  | "unknown";

export function classifySourceError(error: unknown): SourceErrorClass {
  const message = error instanceof Error ? error.message : String(error);
  if (/403|forbidden/i.test(message)) return "forbidden";
  if (/401|unauthorized/i.test(message)) return "unauthorized";
  if (/429|rate.?limit/i.test(message)) return "rate_limited";
  if (/timeout|timed out|abort/i.test(message)) return "timeout";
  if (/5\d\d|server error/i.test(message)) return "server_error";
  if (/invalid|non-json|malformed/i.test(message)) return "invalid_response";
  if (/fetch failed|network/i.test(message)) return "network";
  return "unknown";
}

export interface FeedSource {
  fetch(url: string): Promise<FeedDocument>;
}

export interface FeedSourceAdapter extends FeedSource {
  supports(url: string): boolean;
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
