import { once } from "node:events";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeHealthServer, startHealthServer } from "../src/health/server.js";

describe("health server", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      await closeHealthServer(server);
      server = undefined;
    }
  });

  async function start(checkDatabase: () => Promise<void>): Promise<string> {
    server = startHealthServer(0, checkDatabase);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Health server did not bind");
    return `http://127.0.0.1:${address.port}/health`;
  }

  it("serves GET and HEAD with the same healthy status and no HEAD body", async () => {
    const checkDatabase = vi.fn().mockResolvedValue(undefined);
    const url = await start(checkDatabase);

    const getResponse = await fetch(url);
    const getBody = await getResponse.json();
    const headResponse = await fetch(url, { method: "HEAD" });

    expect(getResponse.status).toBe(200);
    expect(getBody.status).toBe("ok");
    expect(headResponse.status).toBe(getResponse.status);
    expect(headResponse.headers.get("content-type")).toContain("application/json");
    expect(Number(headResponse.headers.get("content-length"))).toBeGreaterThan(0);
    expect(await headResponse.text()).toBe("");
    expect(checkDatabase).toHaveBeenCalledTimes(2);
  });

  it("returns an unavailable status for both GET and HEAD when the database check fails", async () => {
    const checkDatabase = vi.fn().mockRejectedValue(new Error("database unavailable"));
    const url = await start(checkDatabase);

    const headResponse = await fetch(url, { method: "HEAD" });
    const getResponse = await fetch(url);

    expect(headResponse.status).toBe(503);
    expect(await headResponse.text()).toBe("");
    expect(getResponse.status).toBe(503);
    await expect(getResponse.json()).resolves.toMatchObject({ status: "unavailable" });
  });
});
