import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import { DEFAULT_HTTP_ATTEMPTS } from "../config/constants.js";
import type { FeedDocument, NormalizedDiscovery } from "../core/types.js";
import { fetchWithRetry } from "../lib/http.js";
import type { FeedSourceAdapter } from "./interfaces.js";

export const DEFI_LLAMA_PROTOCOLS_URL = "https://api.llama.fi/protocols";

const protocolSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  slug: z.string().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  chain: z.string().nullable().optional(),
  chains: z.array(z.string()).optional(),
  symbol: z.string().nullable().optional(),
});

export class DefiLlamaSource implements FeedSourceAdapter {
  constructor(private readonly config: Pick<AppConfig, "SOURCE_REQUEST_TIMEOUT_MS">) {}

  supports(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && parsed.hostname === "api.llama.fi";
    } catch {
      return false;
    }
  }

  async fetch(url: string): Promise<FeedDocument> {
    const response = await fetchWithRetry(url, {
      headers: { Accept: "application/json", "User-Agent": "YC-Pipeline/1.0" },
      timeoutMs: this.config.SOURCE_REQUEST_TIMEOUT_MS,
      attempts: DEFAULT_HTTP_ATTEMPTS,
    });
    if (!response.ok) throw new Error(`DefiLlama returned HTTP ${response.status}`);

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new Error("DefiLlama returned invalid JSON");
    }
    const parsed = z.array(protocolSchema).safeParse(data);
    if (!parsed.success)
      throw new Error(`DefiLlama returned invalid response: ${parsed.error.message}`);

    const normalized: NormalizedDiscovery[] = parsed.data.slice(0, 200).map((protocol) => {
      const externalId = protocol.slug ?? String(protocol.id ?? protocol.name);
      const location = protocol.chain ?? protocol.chains?.[0] ?? null;
      return {
        kind: "crypto",
        name: protocol.name,
        domain: null,
        website: protocol.url && /^https?:\/\//i.test(protocol.url) ? protocol.url : null,
        description: protocol.description ?? null,
        industry: protocol.category ?? "Crypto / Web3",
        location,
        externalId,
        sourceUrl:
          protocol.url && /^https?:\/\//i.test(protocol.url)
            ? protocol.url
            : `https://defillama.com/protocol/${encodeURIComponent(externalId)}`,
        sourceName: "DefiLlama",
        tags: [
          "crypto",
          "web3",
          ...(protocol.category ? [protocol.category] : []),
          ...(protocol.symbol ? [protocol.symbol] : []),
        ],
        announcedAt: null,
        remote: null,
        jobTitle: null,
        confirmed: false,
      };
    });
    return { title: "DefiLlama protocols", items: [], normalized };
  }
}
