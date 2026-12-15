import { describe, expect, it } from "vitest";
import { scoreOpportunity } from "../src/core/opportunity-scoring.js";
import { createOutreachDraft } from "../src/core/outreach-draft.js";

describe("opportunity scoring", () => {
  it("classifies a verified opening as actively hiring and never calls it a probability", () => {
    const result = scoreOpportunity({
      kind: "hiring",
      discoveredAt: new Date("2026-12-14T00:00:00Z"),
      engineeringRelevant: true,
      verifiedOpening: true,
      founderContactAvailable: true,
      now: new Date("2026-12-15T00:00:00Z"),
    });

    expect(result.kind).toBe("actively_hiring");
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.explanation).not.toMatch(/probability|hired/i);
  });

  it("creates an honest human-review draft and never invents a job", () => {
    const draft = createOutreachDraft({
      company: "Example AI",
      whatItDoes: "builds AI developer tools",
      industry: "Software",
      location: "Remote",
      verifiedOpening: null,
      sourceUrl: "https://example.com/news",
      candidateProfile: "I build TypeScript services and developer tooling.",
      intention: "engineering-internship",
    });

    expect(draft.subject).toContain("Example AI");
    expect(draft.body).toContain("Would you be open");
    expect(draft.body).not.toContain("open position");
    expect(draft.evidenceUrls).toEqual(["https://example.com/news"]);
  });
});
