export const DEFAULT_FEEDS = [
  "https://techcrunch.com/category/venture/feed/",
  "https://news.crunchbase.com/feed/",
  "https://tech.eu/feed/",
  "https://www.eu-startups.com/feed/",
  "https://www.finsmes.com/feed",
  "https://techcabal.com/feed/",
  "https://sifted.eu/feed",
] as const;

export const COMPANY_DEDUPE_DAYS = 14;
export const DEFAULT_FEED_TIMEOUT_MS = 15_000;
export const DEFAULT_HTTP_ATTEMPTS = 3;
export const DEFAULT_ENRICHMENT_CONCURRENCY = 3;
