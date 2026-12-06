import type { FeedItem } from "./types.js";

const SEED = /\b(pre-?seed|seed\s+(round|funding|stage|investment)|seed)\b/i;
const VERB = /\b(raises?|raised|secures?|secured|closes?|closed|lands?|bags?|announces?)\b/i;
const BOOST =
  /\b(react|typescript|node|saas|developer|dev tools|ai|remote|crypto|cryptocurrency|web3|blockchain|defi)\b/i;

export function itemText(item: FeedItem): string {
  return `${item.title ?? ""} ${item.contentSnippet ?? ""}`;
}

export function isSeedNews(item: FeedItem): boolean {
  const text = itemText(item);
  return SEED.test(text) && VERB.test(text);
}

export function scoreSeedNews(item: FeedItem): string {
  return BOOST.test(itemText(item)) ? "⭐" : "";
}
