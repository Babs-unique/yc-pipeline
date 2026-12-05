import { describe, expect, it, vi } from "vitest";
import type { ExtractedLead } from "../src/core/types.js";
import {
  ApolloAccessError,
  ApolloRateLimitError,
  enrichWithApollo,
  type ApolloBudget,
  type ApolloOperations,
  type PatternFallback,
} from "../src/providers/apollo-enrichment.js";

const lead: ExtractedLead = {
  isSeedRound: true,
  company: "Acme",
  domain: "acme.com",
  amount: null,
  roundType: "seed",
  investors: [],
  founders: [
    { name: "Jane Doe", title: "Founder" },
    { name: "John Smith", title: "Co-founder" },
  ],
  whatItDoes: null,
  hiringSignal: null,
  remoteFriendly: null,
  techHints: [],
};

function setup(apollo: ApolloOperations) {
  const budget: ApolloBudget = {
    reserve: vi.fn(async () => true),
    deferFor: vi.fn(async () => {}),
  };
  const fallback: PatternFallback = {
    guess: vi.fn(async () => [
      {
        name: "Jane Doe",
        title: null,
        email: "jane@acme.com",
        status: "guess",
        score: null,
        source: "pattern",
      },
    ]),
  };
  const logger = { warn: vi.fn() };
  return { apollo, budget, fallback, logger };
}

describe("Apollo email enrichment fallback order", () => {
  it("uses Apollo person enrichment first and preserves its email status", async () => {
    const enrichPerson = vi
      .fn()
      .mockResolvedValueOnce({
        email: "jane@acme.com",
        emailStatus: "valid" as const,
        name: "Jane Doe",
        title: "Founder & CEO",
        domain: "acme.com",
      })
      .mockResolvedValueOnce(null);
    const mocks = setup({
      enrichPerson,
    });

    const result = await enrichWithApollo(
      lead,
      mocks.apollo,
      mocks.budget,
      mocks.fallback,
      mocks.logger,
    );

    expect(mocks.apollo.enrichPerson).toHaveBeenCalledTimes(2);
    expect(mocks.apollo.enrichPerson).toHaveBeenCalledWith("Jane Doe", "Acme", "acme.com");
    expect(mocks.fallback.guess).not.toHaveBeenCalled();
    expect(result.contacts[0]?.status).toBe("valid");
    expect(result.contacts[0]?.source).toBe("apollo-enrichment");
  });

  it("uses DNS-checked guesses when Apollo finds no email", async () => {
    const mocks = setup({ enrichPerson: vi.fn(async () => null) });

    const result = await enrichWithApollo(
      lead,
      mocks.apollo,
      mocks.budget,
      mocks.fallback,
      mocks.logger,
    );

    expect(mocks.apollo.enrichPerson).toHaveBeenCalledTimes(2);
    expect(mocks.fallback.guess).toHaveBeenCalledTimes(2);
    expect(result.contacts[0]?.status).toBe("guess");
  });

  it("honors Apollo retry-after and stops requests for this enrichment run", async () => {
    const mocks = setup({
      enrichPerson: vi.fn(async () => {
        throw new ApolloRateLimitError(90);
      }),
    });

    const result = await enrichWithApollo(
      lead,
      mocks.apollo,
      mocks.budget,
      mocks.fallback,
      mocks.logger,
    );

    expect(mocks.apollo.enrichPerson).toHaveBeenCalledOnce();
    expect(mocks.budget.deferFor).toHaveBeenCalledWith(90);
    expect(mocks.fallback.guess).toHaveBeenCalledTimes(2);
    expect(result.contacts[0]?.status).toBe("guess");
  });

  it("stops Apollo on a scoped-key denial and reports it before using the fallback", async () => {
    const mocks = setup({
      enrichPerson: vi.fn(async () => {
        throw new ApolloAccessError(403);
      }),
    });

    await enrichWithApollo(lead, mocks.apollo, mocks.budget, mocks.fallback, mocks.logger);

    expect(mocks.apollo.enrichPerson).toHaveBeenCalledOnce();
    expect(mocks.logger.warn).toHaveBeenCalledOnce();
    expect(mocks.fallback.guess).toHaveBeenCalledTimes(2);
  });

  it("uses the company name when the article has not established a domain", async () => {
    const mocks = setup({
      enrichPerson: vi.fn(async () => null),
    });
    const noDomainLead = { ...lead, domain: null };

    await enrichWithApollo(noDomainLead, mocks.apollo, mocks.budget, mocks.fallback, mocks.logger);

    expect(mocks.apollo.enrichPerson).toHaveBeenCalledWith("Jane Doe", "Acme", null);
    expect(mocks.fallback.guess).not.toHaveBeenCalled();
  });

  it("uses an Apollo-discovered company domain for pattern fallback when no email is returned", async () => {
    const mocks = setup({
      enrichPerson: vi.fn(async () => ({
        email: null,
        emailStatus: "unknown" as const,
        name: "Jane Doe",
        title: "Founder",
        domain: "acme.example",
      })),
    });
    const noDomainLead = { ...lead, domain: null };

    const result = await enrichWithApollo(
      noDomainLead,
      mocks.apollo,
      mocks.budget,
      mocks.fallback,
      mocks.logger,
    );

    expect(mocks.fallback.guess).toHaveBeenCalledWith("acme.example", "Jane Doe");
    expect(result.domain).toBe("acme.example");
  });
});
