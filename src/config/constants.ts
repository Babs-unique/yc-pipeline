export const DEFAULT_FEEDS = [
  "https://yc-oss.github.io/api/changes/latest.json",
  "https://techcrunch.com/category/venture/feed/",
  "https://news.crunchbase.com/feed/",
  "https://tech.eu/feed/",
  "https://sifted.eu/feed",
  "https://techcabal.com/feed/",
  "https://www.startupdaily.net/topic/funding/feed/",
  "https://www.uktech.news/funding/feed",
  "https://www.ycombinator.com/blog/feed",
  "https://www.coindesk.com/arc/outboundfeeds/rss/",
  "https://cointelegraph.com/rss",
  "https://decrypt.co/feed",
  "https://www.theblock.co/rss.xml",
  "https://blockworks.com/feed",
] as const;

export const COMPANY_DEDUPE_DAYS = 14;
export const DEFAULT_FEED_TIMEOUT_MS = 15_000;
export const DEFAULT_HTTP_ATTEMPTS = 3;
export const DEFAULT_ENRICHMENT_CONCURRENCY = 3;
