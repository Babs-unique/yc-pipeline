import { describe, expect, it, vi } from "vitest";
import type { ExtractedLead } from "../src/core/types.js";
import {
  enrichWithFallback,
  HunterRateLimitError,
  type HunterBudget,
  type HunterOperations,
  type PatternFallback,
} from "../src/providers/enrichment-strategy.js";

const lead: ExtractedLead = {
  isSeedRound: true,
  company: "Acme",
  domain: "acme.com",
  amount: null,
  roundType: "seed",
  investors: [],
  founders: [{ name: "Jane Doe", title: "Founder" }],
  whatItDoes: null,
  hiringSignal: null,
  remoteFriendly: null,
  techHints: [],
};

function setup(hunter: HunterOperations) {
  const budget: HunterBudget = {
    reserve: vi.fn(async () => true),
    blockForToday: vi.fn(async () => {}),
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
  return { budget, fallback, hunter };
}

describe("email enrichment fallback order", () => {
  it("uses founder finder and verifier before stopping", async () => {
    const mocks = setup({
      find: vi.fn(async () => ({ email: "jane@acme.com", domain: "acme.com", score: 90 })),
      verify: vi.fn(async () => "valid" as const),
      search: vi.fn(async () => null),
    });
    const result = await enrichWithFallback(lead, mocks.hunter, mocks.budget, mocks.fallback);
    expect(mocks.hunter.find).toHaveBeenCalledOnce();
    expect(mocks.hunter.verify).toHaveBeenCalledOnce();
    expect(mocks.hunter.search).not.toHaveBeenCalled();
    expect(mocks.fallback.guess).not.toHaveBeenCalled();
    expect(result.contacts[0]?.status).toBe("valid");
  });

  it("uses domain search and then DNS pattern guesses when Hunter returns no contacts", async () => {
    const mocks = setup({
      find: vi.fn(async () => ({ email: null, domain: null, score: null })),
      verify: vi.fn(async () => "unknown" as const),
      search: vi.fn(async () => null),
    });
    const result = await enrichWithFallback(lead, mocks.hunter, mocks.budget, mocks.fallback);
    expect(mocks.hunter.find).toHaveBeenCalledOnce();
    expect(mocks.hunter.search).toHaveBeenCalledOnce();
    expect(mocks.fallback.guess).toHaveBeenCalledOnce();
    expect(result.contacts[0]?.status).toBe("guess");
  });

  it("blocks Hunter for the day on 429 before trying the free fallback", async () => {
    const mocks = setup({
      find: vi.fn(async () => {
        throw new HunterRateLimitError();
      }),
      verify: vi.fn(async () => "unknown" as const),
      search: vi.fn(async () => null),
    });
    const result = await enrichWithFallback(lead, mocks.hunter, mocks.budget, mocks.fallback);
    expect(mocks.budget.blockForToday).toHaveBeenCalledOnce();
    expect(mocks.hunter.search).not.toHaveBeenCalled();
    expect(mocks.fallback.guess).toHaveBeenCalledOnce();
    expect(result.contacts[0]?.status).toBe("guess");
  });
});
