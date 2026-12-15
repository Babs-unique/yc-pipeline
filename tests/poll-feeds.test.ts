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
  it("processes YC discoveries on the first successful poll without article extraction", async () => {
    const sourceUrl = "https://www.ycombinator.com/companies/example-ai";
    const notification = {
      id: "lead-id",
      kind: "yc_company" as const,
      batch: "Winter 2027",
      company: "Example AI",
      amount: null,
      roundType: null,
      whatItDoes: "AI for useful work",
      investors: [],
      hiringSignal: null,
      remoteFriendly: null,
      sourceName: "YC OSS API",
      sourceUrl,
      contacts: [],
      score: "",
    };
    const repository: PollStore = {
      isSeen: vi.fn(async () => false),
      markSeen: vi.fn(async () => {}),
      recordFeedSuccess: vi.fn(async () => false),
      completeFeedBaseline: vi.fn(async () => {}),
      recordFeedFailure: vi.fn(async () => 1),
      saveLead: vi.fn(async () => ({ duplicate: false, notification })),
    };
    const source: FeedSource = {
      fetch: vi.fn(async () => ({
        title: "YC OSS API",
        items: [],
        discoveries: [
          {
            name: "Example AI",
            batch: "Winter 2027",
            url: sourceUrl,
            website: null,
            oneLiner: "AI for useful work",
            tags: [],
            hiring: false,
            regions: [],
          },
        ],
      })),
    };
    const extractor: LeadExtractor = {
      extract: vi.fn(async () => {
        throw new Error("YC discoveries must not use article extraction");
      }),
    };
    const emailProvider: EmailProvider = {
      enrich: vi.fn(async () => {
        throw new Error("YC discoveries do not provide founder data");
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
      ["https://yc-oss.github.io/api/changes/latest.json"],
    );

    await job.poll();

    expect(repository.saveLead).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "yc_company", batch: "Winter 2027" }),
    );
    expect(repository.markSeen).toHaveBeenCalledWith(sourceUrl, "YC OSS API");
    expect(notifier.sendLead).toHaveBeenCalledWith(notification);
    expect(extractor.extract).not.toHaveBeenCalled();
    expect(emailProvider.enrich).not.toHaveBeenCalled();
  });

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
