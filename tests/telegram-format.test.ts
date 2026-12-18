import { describe, expect, it } from "vitest";
import { formatLeadText } from "../src/bot/telegram-bot.js";
import type { LeadNotification } from "../src/core/types.js";

describe("Telegram filing links", () => {
  it("displays SEC filing detail and primary document URLs separately", () => {
    const text = formatLeadText({
      id: "lead-id",
      kind: "sec_filing",
      batch: null,
      company: "Example issuer",
      amount: null,
      roundType: null,
      whatItDoes: "Form D signal",
      investors: [],
      hiringSignal: null,
      remoteFriendly: null,
      sourceName: "SEC EDGAR",
      sourceUrl: "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
      filingDetailUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
      primaryDocumentUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/xslFormDX08/primary_doc.xml",
      contacts: [],
      score: "",
    } satisfies LeadNotification);

    expect(text).toContain(
      "SEC filing: https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
    );
    expect(text).toContain(
      "Primary document: https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/xslFormDX08/primary_doc.xml",
    );
    expect(text).not.toContain("%2F");
  });
});
