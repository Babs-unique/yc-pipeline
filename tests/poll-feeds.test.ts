import { describe, expect, it, vi } from "vitest";
import type { PollStore } from "../src/db/ports.js";
import type {
  FeedSource,
  LeadExtractor,
  EmailProvider,
  Notifier,
} from "../src/providers/interfaces.js";
import { FeedPollJob } from "../src/jobs/poll-feeds.js";

interface TestLogger {
  child(fields: object): TestLogger;
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
  error(fields: object, message: string): void;
}

describe("feed poll baselines", () => {
  it("silently baselines a feed when its first successful fetch follows another feed failure", async () => {
    const urls = ["https://feed-one.test/rss", "https://feed-two.test/rss"] as const;
    const seen = new Set<string>();
    const initialized = new Set<string>();
    let secondFeedFailed = true;
    const repository: PollStore = {
      isSeen: vi.fn(async (url) => seen.has(url)),
      markSeen: vi.fn(async (url) => {
        seen.add(url);
      }),
      recordFeedSuccess: vi.fn(async (url) => initialized.has(url)),
      completeFeedBaseline: vi.fn(async (url) => {
        initialized.add(url);
      }),
      recordFeedFailure: vi.fn(async () => 1),
      saveLead: vi.fn(async () => ({ duplicate: false, notification: null })),
    };
    const source: FeedSource = {
      fetch: vi.fn(async (url) => {
        if (url === urls[1] && secondFeedFailed) {
          throw new Error("temporary feed outage");
        }
        return {
          title: url,
          items: [{ title: "Startup raises a seed round", link: `${url}/old-story` }],
        };
      }),
    };
    const extractor: LeadExtractor = {
      extract: vi.fn(async () => {
        throw new Error("baseline must not extract");
      }),
    };
    const emailProvider: EmailProvider = {
      enrich: vi.fn(async () => {
        throw new Error("baseline must not enrich");
      }),
    };
    const notifier: Notifier = {
      sendLead: vi.fn(async () => {}),
      sendAlert: vi.fn(async () => {}),
    };
    const logger: TestLogger = {
      child: () => logger,
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const job = new FeedPollJob(
      { FEED_FAILURE_ALERT_THRESHOLD: 3 },
      source,
      extractor,
      emailProvider,
      repository,
      notifier,
      logger,
      { lastPollAt: null, paused: false },
      urls,
    );

    await job.poll();
    secondFeedFailed = false;
    await job.poll();

    expect(extractor.extract).not.toHaveBeenCalled();
    expect(seen).toEqual(new Set(urls.map((url) => `${url}/old-story`)));
    expect(initialized).toEqual(new Set(urls));
    expect(repository.completeFeedBaseline).toHaveBeenCalledTimes(2);
  });
});
