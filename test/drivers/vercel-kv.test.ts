import { Redis } from "@upstash/redis";
import { describe, expect, it } from "vitest";
import vercelKVDriver from "../../src/drivers/vercel-kv";
import { testDriver } from "./utils";

const hasEnv = process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN;

describe("drivers: vercel-kv (client setup)", () => {
  it("throws when url or token env vars are missing", () => {
    const driver = vercelKVDriver({ env: "TEST_MISSING_KV" });
    expect(() => driver.getInstance?.()).toThrow(
      /TEST_MISSING_KV_REST_API_URL/
    );

    const driverNoToken = vercelKVDriver({
      url: "https://example.upstash.io",
      env: "TEST_MISSING_KV",
    });
    expect(() => driverNoToken.getInstance?.()).toThrow(
      /TEST_MISSING_KV_REST_API_TOKEN/
    );
  });

  it("creates an @upstash/redis client using the configured env prefix", () => {
    const prevUrl = process.env.CUSTOM_KV_REST_API_URL;
    const prevToken = process.env.CUSTOM_KV_REST_API_TOKEN;
    process.env.CUSTOM_KV_REST_API_URL = "https://example.upstash.io";
    process.env.CUSTOM_KV_REST_API_TOKEN = "test-token";
    try {
      const driver = vercelKVDriver({ env: "CUSTOM_KV" });
      expect(driver.getInstance?.()).toBeInstanceOf(Redis);
    } finally {
      if (prevUrl === undefined) {
        delete process.env.CUSTOM_KV_REST_API_URL;
      } else {
        process.env.CUSTOM_KV_REST_API_URL = prevUrl;
      }
      if (prevToken === undefined) {
        delete process.env.CUSTOM_KV_REST_API_TOKEN;
      } else {
        process.env.CUSTOM_KV_REST_API_TOKEN = prevToken;
      }
    }
  });
});

describe.skipIf(!hasEnv)("drivers: vercel-kv", async () => {
  testDriver({
    driver: () => vercelKVDriver({}),
  });
});
