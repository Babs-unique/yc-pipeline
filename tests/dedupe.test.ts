import { describe, expect, it } from "vitest";
import { isWithinDedupeWindow, normalizeCompanyName, normalizeDomain } from "../src/core/dedupe.js";

describe("company dedupe rules", () => {
  it("normalizes names and domains consistently", () => {
    expect(normalizeCompanyName("  Café & Co. ")).toBe("cafe and co");
    expect(normalizeDomain("HTTPS://WWW.Acme.io/team")).toBe("acme.io");
    expect(normalizeDomain(null)).toBeNull();
  });

  it("includes recent items but excludes the 14-day boundary and future dates", () => {
    const now = new Date("2026-12-04T00:00:00Z");
    expect(isWithinDedupeWindow(new Date("2026-12-03T00:00:00Z"), now)).toBe(true);
    expect(isWithinDedupeWindow(new Date("2026-11-20T00:00:00Z"), now)).toBe(false);
    expect(isWithinDedupeWindow(new Date("2026-12-05T00:00:00Z"), now)).toBe(false);
  });
});
