import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSecFilingUrls,
  SecEdgarSource,
  SEC_FORM_D_URL,
} from "../src/providers/sec-edgar-source.js";
import { DefiLlamaSource, DEFI_LLAMA_PROTOCOLS_URL } from "../src/providers/defillama-source.js";

describe("normalized public source adapters", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes SEC Form D as an unconfirmed supporting signal", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          hits: {
            hits: [
              {
                _source: {
                  adsh: "0002171047-26-000001",
                  ciks: ["0002171047"],
                  display_names: ["Frolic Catalyst Fund I, LP"],
                  file_date: "2026-12-17",
                  biz_locations: ["Seattle, WA"],
                  form: "D",
                },
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          cik: "0002171047",
          filings: {
            recent: {
              accessionNumber: ["0002171047-26-000001"],
              form: ["D"],
              filingDate: ["2026-12-17"],
              primaryDocument: ["xslFormDX08/primary_doc.xml"],
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const logger = { warn: vi.fn() };

    const source = new SecEdgarSource(
      {
        SEC_CONTACT_EMAIL: "test@example.com",
        SOURCE_REQUEST_TIMEOUT_MS: 15000,
        SOURCE_MIN_INTERVAL_MS: 1,
      },
      logger,
    );
    const result = await source.fetch(SEC_FORM_D_URL);
    expect(result.normalized).toHaveLength(1);
    expect(result.normalized?.[0]).toMatchObject({
      kind: "sec_filing",
      name: "Frolic Catalyst Fund I, LP",
      location: "Seattle, WA",
      confirmed: false,
      sourceUrl: "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
      filingDetailUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
      primaryDocumentUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/xslFormDX08/primary_doc.xml",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      "User-Agent": "YC-Pipeline/1.0 (test@example.com)",
    });
  });

  it("builds validated detail and primary document URLs from SEC metadata", () => {
    expect(
      buildSecFilingUrls("0002171047", "0002171047-26-000001", "xslFormDX08/primary_doc.xml"),
    ).toEqual({
      filingDetailUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/index.html",
      primaryDocumentUrl:
        "https://www.sec.gov/Archives/edgar/data/2171047/000217104726000001/xslFormDX08/primary_doc.xml",
    });
    expect(() =>
      buildSecFilingUrls("invalid-cik", "0002171047-26-000001", "primary_doc.xml"),
    ).toThrow("invalid CIK");
    expect(() =>
      buildSecFilingUrls("0002171047", "0002171047-26-000001", "../primary_doc.xml"),
    ).toThrow("invalid primaryDocument");
  });

  it("logs a genuine SEC 403 response and does not retry it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("denied", {
        status: 403,
        headers: {
          "content-type": "text/plain",
          "x-request-id": "sec-test-request",
          "set-cookie": "must-not-be-logged",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const logger = { warn: vi.fn() };
    const source = new SecEdgarSource(
      {
        SEC_CONTACT_EMAIL: "test@example.com",
        SOURCE_REQUEST_TIMEOUT_MS: 15000,
        SOURCE_MIN_INTERVAL_MS: 1,
      },
      logger,
    );

    await expect(source.fetch(SEC_FORM_D_URL)).rejects.toThrow("HTTP 403");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 403,
        headers: expect.objectContaining({ "x-request-id": "sec-test-request" }),
      }),
      expect.stringContaining("not retrying"),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("must-not-be-logged");
  });

  it("reports a malformed SEC request URL without making a request or labeling it a 403", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const logger = { warn: vi.fn() };
    const source = new SecEdgarSource(
      {
        SEC_CONTACT_EMAIL: "test@example.com",
        SOURCE_REQUEST_TIMEOUT_MS: 15000,
        SOURCE_MIN_INTERVAL_MS: 1,
      },
      logger,
    );

    await expect(source.fetch("https://[::1")).rejects.toThrow("SEC request URL is malformed");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("retries an SEC 429 after the Retry-After window", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("limited", { status: 429, headers: { "retry-after": "0" } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          hits: {
            hits: [
              {
                _source: {
                  adsh: "0002171047-26-000001",
                  ciks: ["0002171047"],
                  display_names: ["Frolic Catalyst Fund I, LP"],
                  form: "D",
                },
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          cik: "0002171047",
          filings: {
            recent: {
              accessionNumber: ["0002171047-26-000001"],
              form: ["D"],
              filingDate: ["2026-12-17"],
              primaryDocument: ["xslFormDX08/primary_doc.xml"],
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const logger = { warn: vi.fn() };
    const source = new SecEdgarSource(
      {
        SEC_CONTACT_EMAIL: "test@example.com",
        SOURCE_REQUEST_TIMEOUT_MS: 15000,
        SOURCE_MIN_INTERVAL_MS: 1,
      },
      logger,
    );

    const result = await source.fetch(SEC_FORM_D_URL);
    expect(result.normalized).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("normalizes DefiLlama protocols as ecosystem records, not funding", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json([
          {
            id: 1,
            slug: "example-dex",
            name: "Example DEX",
            description: "A decentralized exchange",
            category: "Dexs",
            url: "https://example-dex.test",
            chain: "Ethereum",
            symbol: "DEX",
          },
        ]),
      ),
    );
    const source = new DefiLlamaSource({ SOURCE_REQUEST_TIMEOUT_MS: 15000 });
    const result = await source.fetch(DEFI_LLAMA_PROTOCOLS_URL);
    expect(result.normalized?.[0]).toMatchObject({
      kind: "crypto",
      name: "Example DEX",
      industry: "Dexs",
      location: "Ethereum",
      confirmed: false,
    });
  });
});
