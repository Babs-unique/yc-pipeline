import { afterEach, describe, expect, it, vi } from "vitest";
import { SecEdgarSource, SEC_FORM_D_URL } from "../src/providers/sec-edgar-source.js";
import { DefiLlamaSource, DEFI_LLAMA_PROTOCOLS_URL } from "../src/providers/defillama-source.js";

describe("normalized public source adapters", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes SEC Form D as an unconfirmed supporting signal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          hits: {
            hits: [
              {
                _id: "0001234567-26-000001",
                _source: {
                  ciks: ["1234567"],
                  display_names: ["Example Robotics"],
                  filed_at: "2026-12-14",
                  biz_locations: ["California"],
                  s3: { name: "primary_doc.xml" },
                },
              },
            ],
          },
        }),
      ),
    );

    const source = new SecEdgarSource({
      SEC_USER_AGENT: "YC-Pipeline/1.0 test",
      SOURCE_REQUEST_TIMEOUT_MS: 15000,
    });
    const result = await source.fetch(SEC_FORM_D_URL);
    expect(result.normalized).toHaveLength(1);
    expect(result.normalized?.[0]).toMatchObject({
      kind: "sec_filing",
      name: "Example Robotics",
      location: "California",
      confirmed: false,
    });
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
