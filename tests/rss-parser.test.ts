import { afterEach, describe, expect, it, vi } from "vitest";
import { RssFeedSource } from "../src/providers/rss-parser.js";

describe("RSS feed source", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("explains publisher-denied 403s and does not retry them", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new RssFeedSource().fetch("https://blocked.example/feed")).rejects.toThrow(
      "HTTP 403: the publisher denied this request",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("parses an accessible feed", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          "<rss version='2.0'><channel><title>Test</title><item><title>Startup raises seed</title><link>https://example.com/story</link></item></channel></rss>",
          { status: 200, headers: { "content-type": "application/rss+xml" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(new RssFeedSource().fetch("https://working.example/feed")).resolves.toMatchObject({
      title: "Test",
      items: [{ title: "Startup raises seed", link: "https://example.com/story" }],
    });
  });
});
