import { describe, expect, it } from "vitest";
import { normalizeExtractedLead, parseExtractorJson } from "../src/core/extractor-normalization.js";

describe("extractor JSON normalization", () => {
  it("normalizes absent, malformed, and partial fields without inventing facts", () => {
    expect(
      normalizeExtractedLead({
        is_seed_round: "true",
        company: "  Acme  ",
        investors: [" Fund A ", 5],
        founders: [{ name: "Jane Doe", title: 12 }, { name: "" }],
        remote_friendly: "yes",
      }),
    ).toEqual({
      isSeedRound: false,
      company: "Acme",
      domain: null,
      amount: null,
      roundType: null,
      investors: ["Fund A"],
      founders: [{ name: "Jane Doe", title: null }],
      whatItDoes: null,
      hiringSignal: null,
      remoteFriendly: null,
      techHints: [],
    });
  });

  it("accepts a fenced JSON object and rejects non-JSON output", () => {
    expect(
      parseExtractorJson('```json\n{"is_seed_round":true,"company":"Acme"}\n```').company,
    ).toBe("Acme");
    expect(() => parseExtractorJson("not JSON")).toThrow("Could not parse extractor JSON");
    expect(() => parseExtractorJson("[]")).toThrow("must be a JSON object");
  });
});
