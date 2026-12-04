import { OutreachStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { retentionCutoffs } from "../src/core/cleanup-policy.js";
import type { CleanupStore } from "../src/db/ports.js";
import { CleanupJob } from "../src/jobs/cleanup.js";

describe("cleanup retention policy", () => {
  it("computes configured cutoffs from one clock value", () => {
    const now = new Date("2026-12-04T12:00:00Z");
    const result = retentionCutoffs(now, { seen: 14, newLeads: 45, skippedLeads: 14, usage: 60 });
    expect(result.seenBefore.toISOString()).toBe("2026-11-20T12:00:00.000Z");
    expect(result.newLeadsBefore.toISOString()).toBe("2026-10-20T12:00:00.000Z");
    expect(result.skippedLeadsBefore).toEqual(result.seenBefore);
    expect(result.usageBefore.toISOString()).toBe("2026-10-05T12:00:00.000Z");
  });

  it("deletes only stale new/skipped leads in bounded batches, retaining contacted/replied", async () => {
    const calls: Array<{ status: OutreachStatus; before: Date; take: number }> = [];
    const repository: CleanupStore = {
      tryAcquireCleanupLock: vi.fn(async () => true),
      releaseCleanupLock: vi.fn(async () => {}),
      deleteSeenBatch: vi.fn(async () => 0),
      deleteLeadsBatch: vi.fn(async (status: OutreachStatus, before: Date, take: number) => {
        calls.push({ status, before, take });
        return 0;
      }),
      deleteUsageBatch: vi.fn(async () => 0),
    };
    const logger = { info: vi.fn(), error: vi.fn() };
    const job = new CleanupJob(
      {
        CLEANUP_BATCH_SIZE: 100,
        SEEN_RETENTION_DAYS: 14,
        NEW_LEAD_RETENTION_DAYS: 45,
        SKIPPED_LEAD_RETENTION_DAYS: 14,
        USAGE_RETENTION_DAYS: 60,
      },
      repository,
      logger,
    );

    await job.run(new Date("2026-12-04T12:00:00Z"));

    expect(calls.map((call) => call.status)).toEqual([OutreachStatus.new, OutreachStatus.skipped]);
    expect(calls.every((call) => call.take === 100)).toBe(true);
    expect(repository.deleteSeenBatch).toHaveBeenCalledOnce();
    expect(repository.deleteUsageBatch).toHaveBeenCalledOnce();
    expect(repository.releaseCleanupLock).toHaveBeenCalledOnce();
  });
});
