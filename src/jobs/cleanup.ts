import { OutreachStatus } from "@prisma/client";
import type { AppConfig } from "../config/env.js";
import { retentionCutoffs } from "../core/cleanup-policy.js";
import type { CleanupStore } from "../db/ports.js";

interface Logger {
  info(fields: object, message: string): void;
  error(fields: object, message: string): void;
}

export class CleanupJob {
  private running = false;

  constructor(
    private readonly config: Pick<
      AppConfig,
      | "CLEANUP_BATCH_SIZE"
      | "SEEN_RETENTION_DAYS"
      | "NEW_LEAD_RETENTION_DAYS"
      | "SKIPPED_LEAD_RETENTION_DAYS"
      | "USAGE_RETENTION_DAYS"
    >,
    private readonly repository: CleanupStore,
    private readonly logger: Logger,
  ) {}

  async run(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    let lockAcquired = false;
    try {
      lockAcquired = await this.repository.tryAcquireCleanupLock();
      if (!lockAcquired) {
        this.logger.info({}, "Cleanup skipped because another worker holds the cleanup lock");
        return;
      }
      const cutoffs = retentionCutoffs(now, {
        seen: this.config.SEEN_RETENTION_DAYS,
        newLeads: this.config.NEW_LEAD_RETENTION_DAYS,
        skippedLeads: this.config.SKIPPED_LEAD_RETENTION_DAYS,
        usage: this.config.USAGE_RETENTION_DAYS,
      });
      const [seen, newLeads, skipped, usage] = await Promise.all([
        this.deleteBatches((take) => this.repository.deleteSeenBatch(cutoffs.seenBefore, take)),
        this.deleteBatches((take) =>
          this.repository.deleteLeadsBatch(OutreachStatus.new, cutoffs.newLeadsBefore, take),
        ),
        this.deleteBatches((take) =>
          this.repository.deleteLeadsBatch(
            OutreachStatus.skipped,
            cutoffs.skippedLeadsBefore,
            take,
          ),
        ),
        this.deleteBatches((take) => this.repository.deleteUsageBatch(cutoffs.usageBefore, take)),
      ]);
      this.logger.info({ seen, newLeads, skipped, usage }, "Cleanup complete");
    } catch (error) {
      this.logger.error({ err: error }, "Cleanup failed");
      throw error;
    } finally {
      try {
        if (lockAcquired) await this.repository.releaseCleanupLock();
      } finally {
        this.running = false;
      }
    }
  }

  private async deleteBatches(remove: (take: number) => Promise<number>): Promise<number> {
    let total = 0;
    while (true) {
      const count = await remove(this.config.CLEANUP_BATCH_SIZE);
      total += count;
      if (count < this.config.CLEANUP_BATCH_SIZE) return total;
    }
  }
}
