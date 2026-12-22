import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";

const h = await harness();
await h.market();

describe("every response (ticket 01)", () => {
  it("returns the served policy version, the minimum supported client, and a request id", async () => {
    const r = await h.call("GET", "/status", {});
    expect(r.status).toBe(200);
    expect(r.headers.get("x-rally-req")).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/); // ULID
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.body).toEqual({ policyVersion: 1, minSupportedClient: expect.any(String), build: "test", database: "ok" });
  });
  it("is never cacheable by an intermediary, and names the policy it used", async () => {
    const p = await h.player("Ada");
    const r = await p.get("/v1/me");
    expect(r.headers.get("cache-control")).toContain("private");
    expect(r.headers.get("x-rally-policy")).toBe("1");
  });
  it("answers an unknown address in the same shape as any refusal", async () => {
    const r = await h.call("GET", "/v1/nothing", {});
    expect([r.status, r.body.error.code]).toEqual([404, "not_found"]);
  });
});
