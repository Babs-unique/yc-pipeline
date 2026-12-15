import { describe, expect, it, vi } from "vitest";
import type { LeadProcessingStore } from "../src/db/ports.js";
import type { LeadNotification, YcCompanyDiscovery } from "../src/core/types.js";
import type { Notifier } from "../src/providers/interfaces.js";
import { processYcDiscovery } from "../src/jobs/process-yc-discovery.js";

describe("YC discovery processing", () => {
  it("persists a normalized YC record and sends its typed notification without article enrichment", async () => {
    const discovery: YcCompanyDiscovery = {
      name: "Example AI",
      batch: "Winter 2027",
      url: "https://www.ycombinator.com/companies/example-ai",
      website: "https://www.example.ai/",
      oneLiner: "AI for useful work",
      tags: ["AI"],
      hiring: true,
      regions: ["Remote"],
    };
    const notification: LeadNotification = {
      id: "lead-id",
      kind: "yc_company",
      batch: "Winter 2027",
      company: discovery.name,
      amount: null,
      roundType: null,
      whatItDoes: discovery.oneLiner,
      investors: [],
      hiringSignal: "YC profile lists hiring",
      remoteFriendly: true,
      sourceName: "YC OSS API",
      sourceUrl: discovery.url,
      contacts: [],
      score: "",
    };
    const repository: LeadProcessingStore = {
      saveLead: vi.fn(async () => ({ duplicate: false, notification })),
      markSeen: vi.fn(async () => {}),
    };
    const notifier: Notifier = {
      sendLead: vi.fn(async () => {}),
      sendAlert: vi.fn(async () => {}),
    };

    await expect(
      processYcDiscovery(discovery, "YC OSS API", { repository, notifier }),
    ).resolves.toBe(true);
    expect(repository.saveLead).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "yc_company",
        batch: "Winter 2027",
        sourceUrl: discovery.url,
        contacts: [],
        lead: expect.objectContaining({
          company: "Example AI",
          domain: "example.ai",
          amount: null,
          roundType: null,
          founders: [],
          remoteFriendly: true,
        }),
      }),
    );
    expect(repository.markSeen).toHaveBeenCalledWith(discovery.url, "YC OSS API");
    expect(notifier.sendLead).toHaveBeenCalledWith(notification);
  });
});
