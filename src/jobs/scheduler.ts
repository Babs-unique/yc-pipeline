import cron, { type ScheduledTask } from "node-cron";
import type { AppConfig } from "../config/env.js";
import type { CleanupJob } from "./cleanup.js";
import type { FeedPollJob } from "./poll-feeds.js";

interface Logger {
  error(fields: object, message: string): void;
}

export class JobScheduler {
  private readonly tasks: ScheduledTask[];
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    config: Pick<AppConfig, "POLL_CRON">,
    pollJob: FeedPollJob,
    cleanupJob: CleanupJob,
    private readonly logger: Logger,
  ) {
    this.tasks = [
      cron.schedule(config.POLL_CRON, () => {
        this.track(() => pollJob.poll(), "Scheduled poll failed");
      }),
      cron.schedule("*/30 * * * *", () => {
        this.track(() => cleanupJob.run(), "Scheduled cleanup failed");
      }),
    ];
  }

  async stop(): Promise<void> {
    for (const task of this.tasks) task.stop();
    await Promise.all(this.inFlight);
  }

  private track(job: () => Promise<void>, message: string): void {
    const task = Promise.resolve()
      .then(job)
      .catch((error: unknown) => {
        this.logger.error({ err: error }, message);
      });
    this.inFlight.add(task);
    void task.then(() => this.inFlight.delete(task));
  }
}
