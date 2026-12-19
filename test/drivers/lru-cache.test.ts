import { it, describe, expect } from "vitest";
import { createStorage } from "../../src/index.ts";
import driver from "../../src/drivers/lru-cache.ts";
import { testDriver } from "./utils.ts";

describe("drivers: lru-cache", () => {
  testDriver({
    driver: driver({}),
  });

  it("supports TTL overrides in seconds for normal and raw writes", async () => {
    let now = 1;
    const storage = createStorage({
      driver: driver({ ttl: 5000, ttlResolution: 0, perf: { now: () => now } }),
    });
    const raw = new Uint8Array([42]);
    await storage.setItem("short", "value", { ttl: 1 });
    await storage.setItemRaw("short-raw", raw, { ttl: 2 });
    await storage.setItem("default", "value");
    await storage.setItem("persistent", "value", { ttl: 0 });

    now += 1001;
    expect(await storage.getItem("short")).toBeNull();
    expect(await storage.getItemRaw("short-raw")).toEqual(raw);
    now += 1000;
    expect(await storage.getItemRaw("short-raw")).toBeNull();
    expect(await storage.getItem("default")).toBe("value");
    now += 3000;
    expect(await storage.getItem("default")).toBeNull();
    expect(await storage.getItem("persistent")).toBe("value");
  });
});

describe("drivers: lru-cache with size", () => {
  testDriver({
    driver: driver({
      maxEntrySize: 50,
    }),
    additionalTests(ctx) {
      it("should not store large items", async () => {
        await ctx.storage.setItem(
          "big",
          "0123456789012345678901234567890123456789012345678901234567890123456789",
        );
        expect(await ctx.storage.getItem("big")).toBe(null);

        await ctx.storage.setItemRaw("bigBuff", Buffer.alloc(100));
        expect(await ctx.storage.getItemRaw("bigBuff")).toBe(null);
      });
    },
  });
});
