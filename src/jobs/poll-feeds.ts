import { randomUUID } from "node:crypto";
import type { AppConfig } from "../config/env.js";
import { DEFAULT_ENRICHMENT_CONCURRENCY, DEFAULT_FEEDS } from "../config/constants.js";
import { isSeedNews } from "../core/seed-filter.js";
import type { FeedItem, NormalizedDiscovery, YcCompanyDiscovery } from "../core/types.js";
import type { PollStore } from "../db/ports.js";
import type {
  LeadExtractor,
  EmailProvider,
  FeedSource,
  Notifier,
} from "../providers/interfaces.js";
import { classifySourceError } from "../providers/interfaces.js";
import { mapWithConcurrency } from "../lib/concurrency.js";
import { processArticle } from "./process-article.js";
import { processYcDiscovery } from "./process-yc-discovery.js";
import { processNormalizedDiscovery } from "./process-normalized-discovery.js";

interface Logger {
  child(fields: object): Logger;
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
  error(fields: object, message: string): void;
}

export interface PollState {
  lastPollAt: Date | null;
  paused: boolean;
}

export class FeedPollJob {
  private running = false;
  private stopping = false;
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly config: Pick<AppConfig, "FEED_FAILURE_ALERT_THRESHOLD">,
    private readonly source: FeedSource,
    private readonly extractor: LeadExtractor,
    private readonly emailProvider: EmailProvider,
    private readonly repository: PollStore,
    private readonly notifier: Notifier,
    private readonly logger: Logger,
    private readonly state: PollState,
    private readonly feeds: readonly string[] = DEFAULT_FEEDS,
  ) {}

  async poll(): Promise<void> {
    if (this.running || this.stopping || this.state.paused) return;
    this.running = true;
    this.inFlight = this.execute();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
      this.running = false;
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    await this.inFlight;
  }

  private async execute(): Promise<void> {
    const requestId = randomUUID();
    const log = this.logger.child({ requestId });
    const fetched = await Promise.all(
      this.feeds.map(async (url) => {
        try {
          const feed = await this.source.fetch(url);
          const baselineComplete = await this.repository.recordFeedSuccess(url, feed.title);
          return {
            url,
            title: feed.title,
            items: feed.items,
            discoveries: feed.discoveries ?? [],
            normalized: feed.normalized ?? [],
            failed: false,
            baseline: !baselineComplete,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const failures = await this.repository.recordFeedFailure(
            url,
            url,
            message,
            classifySourceError(error),
          );
          log.warn({ feed: url, failures, err: message }, "Feed poll failed");
          if (failures === this.config.FEED_FAILURE_ALERT_THRESHOLD) {
            try {
              await this.notifier.sendAlert(
                `Feed has failed ${failures} consecutive polls:\n${url}\n${message}`,
              );
            } catch (alertError) {
              log.error({ feed: url, err: alertError }, "Could not send feed failure alert");
            }
          }
          return {
            url,
            title: url,
            items: [] as FeedItem[],
            discoveries: [],
            normalized: [],
            failed: true,
            baseline: false,
          };
        }
      }),
    );

    const work: Array<{ item: FeedItem; source: string }> = [];
    const discoveryWork: Array<{ discovery: YcCompanyDiscovery; source: string }> = [];
    const normalizedWork: Array<{ discovery: NormalizedDiscovery }> = [];
    const queuedUrls = new Set<string>();
    for (const feed of fetched) {
      for (const item of feed.items) {
        if (!item.link || queuedUrls.has(item.link) || (await this.repository.isSeen(item.link)))
          continue;
        queuedUrls.add(item.link);
        if (feed.baseline || !isSeedNews(item)) {
          await this.repository.markSeen(item.link, feed.title);
        } else {
          work.push({ item, source: feed.title });
        }
      }
      for (const discovery of feed.discoveries) {
        if (queuedUrls.has(discovery.url) || (await this.repository.isSeen(discovery.url)))
          continue;
        queuedUrls.add(discovery.url);
        discoveryWork.push({ discovery, source: feed.title });
      }
      for (const discovery of feed.normalized) {
        if (
          queuedUrls.has(discovery.sourceUrl) ||
          (await this.repository.isSeen(discovery.sourceUrl))
        )
          continue;
        queuedUrls.add(discovery.sourceUrl);
        normalizedWork.push({ discovery });
      }
    }

    for (const feed of fetched) {
      if (!feed.failed && feed.baseline) {
        try {
          await this.repository.completeFeedBaseline(feed.url);
        } catch (error) {
          log.error({ feed: feed.url, err: error }, "Could not mark feed baseline complete");
        }
      }
    }

    let sent = 0;
    await mapWithConcurrency(work, DEFAULT_ENRICHMENT_CONCURRENCY, async ({ item, source }) => {
      try {
        if (
          await processArticle(item, source, {
            extractor: this.extractor,
            emailProvider: this.emailProvider,
            repository: this.repository,
            notifier: this.notifier,
          })
        )
          sent++;
      } catch (error) {
        log.error(
          { sourceUrl: item.link, err: error instanceof Error ? error.message : String(error) },
          "Article processing failed; it will be retried on a later poll",
        );
      }
    });
    await mapWithConcurrency(
      discoveryWork,
      DEFAULT_ENRICHMENT_CONCURRENCY,
      async ({ discovery, source }) => {
        try {
          if (
            await processYcDiscovery(discovery, source, {
              repository: this.repository,
              notifier: this.notifier,
            })
          ) {
            sent++;
          }
        } catch (error) {
          log.error(
            {
              sourceUrl: discovery.url,
              err: error instanceof Error ? error.message : String(error),
            },
            "YC company processing failed; it will be retried on a later poll",
          );
        }
      },
    );
    await mapWithConcurrency(
      normalizedWork,
      DEFAULT_ENRICHMENT_CONCURRENCY,
      async ({ discovery }) => {
        try {
          if (
            await processNormalizedDiscovery(discovery, {
              repository: this.repository,
              notifier: this.notifier,
            })
          ) {
            sent++;
          }
        } catch (error) {
          log.error(
            {
              sourceUrl: discovery.sourceUrl,
              err: error instanceof Error ? error.message : String(error),
            },
            "Normalized source record processing failed; it will be retried on a later poll",
          );
        }
      },
    );

    this.state.lastPollAt = new Date();
    log.info(
      { leadsSent: sent, feedsFailed: fetched.filter((feed) => feed.failed).length },
      "Poll complete",
    );
  }
}
