import type { Contact, ExtractedLead, LeadNotification } from "../core/types.js";

export interface PersistLeadInput {
  lead: ExtractedLead;
  contacts: Contact[];
  sourceUrl: string;
  sourceName: string;
  score: string;
}

export interface PersistLeadResult {
  duplicate: boolean;
  notification: LeadNotification | null;
}

export interface LeadSummary {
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
  createdAt: Date;
}
