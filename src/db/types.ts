import type { Contact, ExtractedLead, LeadKind, LeadNotification } from "../core/types.js";

export interface PersistLeadInput {
  kind: LeadKind;
  batch: string | null;
  lead: ExtractedLead;
  contacts: Contact[];
  sourceUrl: string;
  filingDetailUrl?: string | null;
  primaryDocumentUrl?: string | null;
  sourceName: string;
  score: string;
  provenance?: {
    provider: string;
    externalId: string | null;
    contentHash: string;
    payload: unknown;
  };
}

export interface PersistLeadResult {
  duplicate: boolean;
  notification: LeadNotification | null;
}

export interface LeadSummary {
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
  filingDetailUrl: string | null;
  primaryDocumentUrl: string | null;
  contacts: Contact[];
  createdAt: Date;
  industry: string | null;
  location: string | null;
}
