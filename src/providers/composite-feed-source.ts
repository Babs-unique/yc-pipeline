import type { FeedDocument } from "../core/types.js";
import type { FeedSource, FeedSourceAdapter } from "./interfaces.js";

export class CompositeFeedSource implements FeedSource {
  constructor(private readonly adapters: readonly FeedSourceAdapter[]) {
    if (adapters.length === 0) throw new Error("At least one feed source adapter is required");
  }

  fetch(url: string): Promise<FeedDocument> {
    const adapter = this.adapters.find((candidate) => candidate.supports(url));
    if (!adapter) throw new Error(`No source adapter supports ${url}`);
    return adapter.fetch(url);
  }
}
