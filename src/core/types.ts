export interface Founder {
  name: string;
  title: string | null;
}

export interface ExtractedLead {
  isSeedRound: boolean;
  company: string | null;
  domain: string | null;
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
  source: "hunter-finder" | "hunter-search" | "pattern";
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
}

export interface LeadNotification {
  id: string;
  company: string;
  amount: string | null;
  roundType: string | null;
  whatItDoes: string | null;
  investors: string[];
  hiringSignal: string | null;
  remoteFriendly: boolean | null;
  sourceName: string;
  sourceUrl: string;
  contacts: Contact[];
  score: string;
}
