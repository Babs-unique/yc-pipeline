import { describe, expect, it } from "vitest";
import { isSeedNews, scoreSeedNews } from "../src/core/seed-filter.js";

describe("seed funding filter", () => {
  it("accepts seed-round headlines with a funding verb", () => {
    expect(isSeedNews({ title: "Startup raises $4M seed round" })).toBe(true);
    expect(isSeedNews({ title: "Startup secures pre-seed funding" })).toBe(true);
  });

  it("rejects seed-related content without a funding verb", () => {
    expect(isSeedNews({ title: "Startup launches seed-stage product" })).toBe(false);
    expect(isSeedNews({ title: "Startup raises a Series A" })).toBe(false);
  });

  it("boosts stack and remote-friendly signals", () => {
    expect(scoreSeedNews({ contentSnippet: "Remote team builds React dev tools" })).toBe("⭐");
    expect(scoreSeedNews({ title: "Web3 infrastructure startup raises a seed round" })).toBe("⭐");
    expect(scoreSeedNews({ title: "Local hardware company" })).toBe("");
  });
});
