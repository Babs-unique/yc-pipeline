import type { OutreachStatus } from "@prisma/client";
import type { LeadSummary, PersistLeadInput, PersistLeadResult } from "./types.js";

export interface FeedHealth {
  url: string;
  sourceName: string;
  consecutiveFails: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastError: string | null;
  errorClass: string | null;
}

export interface DatabaseStats {
  newCount: number;
  contactedCount: number;
  repliedCount: number;
  skippedCount: number;
  apolloRequestsToday: number;
  databaseBytes: number;
}

export interface SeedwatchStore {
  isSeen(url: string): Promise<boolean>;
  markSeen(url: string, source: string): Promise<void>;
  saveLead(input: PersistLeadInput, now?: Date): Promise<PersistLeadResult>;
  listLeads(kind: "today" | "pending", now?: Date): Promise<LeadSummary[]>;
  updateOutreachStatus(id: string, status: OutreachStatus): Promise<boolean>;
  getLead(id: string): Promise<LeadSummary | null>;
  statistics(now?: Date): Promise<DatabaseStats>;
  feedStates(): Promise<FeedHealth[]>;
  recordFeedSuccess(url: string, sourceName: string): Promise<boolean>;
  completeFeedBaseline(url: string): Promise<void>;
  recordFeedFailure(
    url: string,
    sourceName: string,
    error: string,
    errorClass?: string,
  ): Promise<number>;
  reserveApolloRequest(maxPerDay: number, now?: Date): Promise<boolean>;
  deferApolloUntil(retryAfterSeconds: number, now?: Date): Promise<void>;
  deleteSeenBatch(before: Date, take: number): Promise<number>;
  deleteLeadsBatch(status: OutreachStatus, before: Date, take: number): Promise<number>;
  deleteUsageBatch(before: Date, take: number): Promise<number>;
  tryAcquireCleanupLock(): Promise<boolean>;
  releaseCleanupLock(): Promise<void>;
}

export type LeadProcessingStore = Pick<SeedwatchStore, "markSeen" | "saveLead">;
export type EnrichmentStore = Pick<SeedwatchStore, "reserveApolloRequest" | "deferApolloUntil">;
export type CleanupStore = Pick<
  SeedwatchStore,
  | "tryAcquireCleanupLock"
  | "releaseCleanupLock"
  | "deleteSeenBatch"
  | "deleteLeadsBatch"
  | "deleteUsageBatch"
>;
export type BotStore = Pick<
  SeedwatchStore,
  "listLeads" | "updateOutreachStatus" | "getLead" | "statistics" | "feedStates"
>;
export type PollStore = Pick<
  SeedwatchStore,
  | "isSeen"
  | "markSeen"
  | "recordFeedSuccess"
  | "completeFeedBaseline"
  | "recordFeedFailure"
  | "saveLead"
>;
