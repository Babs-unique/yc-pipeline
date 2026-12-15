import { afterEach, describe, expect, it, vi } from "vitest";
import { CompositeFeedSource } from "../src/providers/composite-feed-source.js";
import { RssFeedSource } from "../src/providers/rss-parser.js";
import { YC_CHANGES_URL, YcOssSource } from "../src/providers/yc-oss-source.js";

describe("YC OSS source adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes added companies from the public changes endpoint", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          added: [
            {
              name: "Example AI",
              slug: "example-ai",
              batch: "Winter 2027",
              url: "https://www.ycombinator.com/companies/example-ai",
              website: "https://example.ai/",
              one_liner: "AI for useful work",
              tags: ["AI", "Developer Tools"],
              isHiring: true,
              regions: ["Remote"],
            },
          ],
        }),
      ),
    );

    await expect(new YcOssSource().fetch(YC_CHANGES_URL)).resolves.toEqual({
      title: "YC OSS API",
      items: [],
      discoveries: [
        {
          name: "Example AI",
          batch: "Winter 2027",
          url: "https://www.ycombinator.com/companies/example-ai",
          website: "https://example.ai/",
          oneLiner: "AI for useful work",
          tags: ["AI", "Developer Tools"],
          hiring: true,
          regions: ["Remote"],
        },
      ],
    });
  });

  it("rejects malformed JSON records instead of returning empty data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ added: [{ name: "Missing" }] })),
    );

    await expect(new YcOssSource().fetch(YC_CHANGES_URL)).rejects.toThrow(
      "YC OSS API returned an invalid response",
    );
  });

  it("dispatches YC data to its adapter and keeps other URLs on RSS", async () => {
    const yc = new YcOssSource();
    const rss = new RssFeedSource();
    const source = new CompositeFeedSource([yc, rss]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));

    expect(yc.supports(YC_CHANGES_URL)).toBe(true);
    expect(rss.supports(YC_CHANGES_URL)).toBe(false);
    expect(rss.supports("https://example.com/feed.xml")).toBe(true);
    await expect(source.fetch("https://example.com/feed.xml")).rejects.toThrow(
      "HTTP 403: the publisher denied this request",
    );
  });
});
