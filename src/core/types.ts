export interface Founder {
  name: string;
  title: string | null;
}

export type LeadKind = "funding" | "yc_company" | "startup" | "crypto" | "sec_filing" | "hiring";

export interface ExtractedLead {
  isSeedRound: boolean;
  company: string | null;
  domain: string | null;
  website?: string | null;
  industry?: string | null;
  location?: string | null;
  providerId?: string | null;
  amount: string | null;
  roundType: string | null;
  investors: string[];
  founders: Founder[];
  whatItDoes: string | null;
  hiringSignal: string | null;
  remoteFriendly: boolean | null;
  techHints: string[];
}

export type EmailStatus = "valid" | "accept_all" | "webmail" | "invalid" | "unknown" | "guess";

export interface Contact {
  name: string;
  title: string | null;
  email: string;
  status: EmailStatus;
  score: number | null;
  source: "apollo-enrichment" | "pattern";
}

export interface FeedItem {
  title?: string;
  link?: string;
  content?: string;
  contentSnippet?: string;
  "content:encoded"?: string;
}

export interface FeedDocument {
  title: string;
  items: FeedItem[];
  discoveries?: YcCompanyDiscovery[];
  normalized?: NormalizedDiscovery[];
}

export interface YcCompanyDiscovery {
  name: string;
  batch: string;
  url: string;
  website: string | null;
  oneLiner: string | null;
  tags: string[];
  hiring: boolean;
  regions: string[];
}

export interface NormalizedDiscovery {
  kind: Extract<LeadKind, "startup" | "crypto" | "sec_filing" | "hiring">;
  name: string;
  domain: string | null;
  website: string | null;
  description: string | null;
  industry: string | null;
  location: string | null;
  externalId: string;
  sourceUrl: string;
  filingDetailUrl?: string | null;
  primaryDocumentUrl?: string | null;
  sourceName: string;
  tags: string[];
  announcedAt: Date | null;
  remote: boolean | null;
  jobTitle: string | null;
  confirmed: boolean;
}

export interface LeadNotification {
  id: string;
  kind: LeadKind;
  batch: string | null;
  company: string;
  amount: string | null;
  roundType: string | null;
  whatItDoes: string | null;
  investors: string[];
  hiringSignal: string | null;
  remoteFriendly: boolean | null;
  sourceName: string;
  sourceUrl: string;
  filingDetailUrl?: string | null;
  primaryDocumentUrl?: string | null;
  contacts: Contact[];
  score: string;
  industry?: string | null;
  location?: string | null;
}
