import { describe, vi, it, expect } from "vitest";
import ioredisMock from "ioredis-mock";
import redisDriver from "../../src/drivers/redis.ts";
import { createStorage } from "../../src/index.ts";
import { testDriver } from "./utils.ts";

vi.mock("ioredis", () => ({
  ...ioredisMock,
  Redis: (ioredisMock as any).default,
}));

describe("drivers: redis", () => {
  it("gets items from different Redis Cluster hash slots", async () => {
    const get = vi.fn(async (key: string) => (key === "test:{one}:a" ? "value" : null));
    const mget = vi.fn(async () => {
      throw new Error("CROSSSLOT");
    });
    class Cluster {
      get = get;
      mget = mget;
    }
    const storage = createStorage({
      driver: redisDriver({
        base: "test",
        cluster: [{ host: "localhost", port: 6379 }],
        lib: { Redis: { Cluster } } as unknown as typeof import("ioredis"),
      }),
    });
    expect(await storage.getItems(["{one}:a", "{two}:b"])).toEqual([
      { key: "{one}:a", value: "value" },
      { key: "{two}:b", value: null },
    ]);
    expect(mget).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(2);
  });

  const binaryDriver = redisDriver({
    base: "test:",
    url: "ioredis://localhost:6379/0",
    lazyConnect: false,
  });

  testDriver({
    driver: binaryDriver,
    additionalTests(ctx) {
      it("saves raw data as binary", async () => {
        const helloBuffer = Buffer.from("Hello, world!", "utf8");
        const byteArray = new Uint8Array(4);
        byteArray[0] = 2;
        byteArray[1] = 0;
        byteArray[2] = 2;
        byteArray[3] = 5;

        await ctx.storage.setItemRaw("s4:a", helloBuffer);
        await ctx.storage.setItemRaw("s5:a", byteArray);

        const client = new (ioredisMock as any).default("ioredis://localhost:6379/0");

        const bufferValue = await client.getBuffer("test:s4:a");
        expect(bufferValue).toEqual(helloBuffer);

        const byteArrayValue = await client.getBuffer("test:s5:a");
        expect(byteArrayValue).toEqual(Buffer.from([2, 0, 2, 5]));

        await client.disconnect();
      });

      it("clear(base) does not treat base as a glob", async () => {
        await ctx.storage.setItem("s1:a", "test_data");
        await ctx.storage.setItem("s2:a", "test_data");
        // `storage.clear(base)` only clears whole mounts, so call the driver
        await ctx.driver.clear!("*", {});
        await ctx.driver.clear!("s[12]", {});
        expect(await ctx.storage.getKeys()).toEqual(expect.arrayContaining(["s1:a", "s2:a"]));
      });

      it("setItems with ttl sets each key with an expiry", async () => {
        await ctx.storage.setItems(
          [
            { key: "s6:a", value: "a" },
            { key: "s6:b", value: "b" },
          ],
          { ttl: 1000 },
        );

        const client = new (ioredisMock as any).default("ioredis://localhost:6379/0");

        expect(await client.get("test:s6:a")).toBe("a");
        expect(await client.get("test:s6:b")).toBe("b");
        expect(await client.ttl("test:s6:a")).toBeGreaterThan(0);

        await client.disconnect();
      });
    },
  });
});
