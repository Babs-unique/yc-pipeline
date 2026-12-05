import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnrichmentStore } from "../src/db/ports.js";
import { ApolloEmailProvider } from "../src/providers/apollo-email-provider.js";

const config = {
  APOLLO_API_KEY: "test-apollo-key",
  MAX_APOLLO_LOOKUPS_PER_DAY: 10,
};

function createStore() {
  return {
    reserveApolloRequest: vi.fn(async () => true),
    deferApolloUntil: vi.fn(async () => {}),
  } satisfies EnrichmentStore;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Apollo API adapter", () => {
  it("uses the official people match endpoint, key header and domain/company query", async () => {
    const store = createStore();
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            person: {
              email: "jane@acme.com",
              email_status: "verified",
              name: "Jane Doe",
              title: "Founder",
              organization: { primary_domain: "acme.com" },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ApolloEmailProvider(config, store, { warn: vi.fn() });

    const result = await provider.enrich({
      isSeedRound: true,
      company: "Acme",
      domain: null,
      amount: null,
      roundType: "seed",
      investors: [],
      founders: [{ name: "Jane Doe", title: "Founder" }],
      whatItDoes: null,
      hiringSignal: null,
      remoteFriendly: null,
      techHints: [],
    });

    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const parsedUrl = new URL(url);
    const headers = new Headers(options.headers);
    expect(parsedUrl.pathname).toBe("/api/v1/people/match");
    expect(parsedUrl.searchParams.get("name")).toBe("Jane Doe");
    expect(parsedUrl.searchParams.get("organization_name")).toBe("Acme");
    expect(parsedUrl.searchParams.get("domain")).toBeNull();
    expect(parsedUrl.searchParams.get("reveal_personal_emails")).toBe("false");
    expect(parsedUrl.searchParams.get("reveal_phone_number")).toBe("false");
    expect(headers.get("x-api-key")).toBe("test-apollo-key");
    expect(result.contacts[0]).toMatchObject({
      email: "jane@acme.com",
      status: "valid",
      source: "apollo-enrichment",
    });
  });

  it("persists Apollo's retry-after cooldown when it responds with 429", async () => {
    const store = createStore();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error_details: { code: "USAGE.RATE_LIMIT.API_RATE_LIMIT_EXCEEDED" } }),
            {
              status: 429,
              headers: { "content-type": "application/json", "retry-after": "45" },
            },
          ),
      ),
    );
    const provider = new ApolloEmailProvider(config, store, { warn: vi.fn() });

    const result = await provider.enrich({
      isSeedRound: true,
      company: "Acme",
      domain: "acme.com",
      amount: null,
      roundType: "seed",
      investors: [],
      founders: [{ name: "Jane Doe", title: null }],
      whatItDoes: null,
      hiringSignal: null,
      remoteFriendly: null,
      techHints: [],
    });

    expect(store.deferApolloUntil).toHaveBeenCalledWith(45);
    expect(result.contacts).toEqual([]);
  });
});
