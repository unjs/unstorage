/// <reference types="@cloudflare/workers-types" />
import { describe, test, expect, afterAll, vi } from "vitest";
import { createStorage, snapshot } from "../../src/index.ts";
import CloudflareR2Binding from "../../src/drivers/cloudflare-r2-binding.ts";
import { testDriver } from "./utils.ts";
import { getPlatformProxy } from "wrangler";

// Resolve the binding by name through the `cloudflare:workers` builtin module
const env = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("cloudflare:workers", () => ({ env }));

describe("drivers: cloudflare-r2-binding", async () => {
  const cfProxy = await getPlatformProxy({ persist: false });
  env.BUCKET = cfProxy.env.BUCKET;
  afterAll(async () => {
    delete env.BUCKET;
    await cfProxy.dispose();
  });

  testDriver({
    driver: CloudflareR2Binding({ base: "base" }),
    async additionalTests(ctx) {
      test("snapshot", async () => {
        await ctx.storage.setItem("s1:a", "test_data");
        await ctx.storage.setItem("s2:a", "test_data");
        await ctx.storage.setItem("s3:a", "test_data");

        const storage = createStorage({
          driver: CloudflareR2Binding({}),
        });

        const storageSnapshot = await snapshot(storage, "");

        expect(storageSnapshot).toMatchInlineSnapshot(`
          {
            "base:s1:a": "test_data",
            "base:s2:a": "test_data",
            "base:s3:a": "test_data",
          }
        `);
      });
      test("native meta", async () => {
        await ctx.storage.setItem("s1:a", "test_data");
        const meta = await ctx.storage.getMeta("/s1/a");
        expect(meta).toEqual(
          expect.objectContaining({
            atime: expect.any(Date),
            mtime: expect.any(Date),
            size: expect.any(Number),
          }),
        );
        const nonExistentMeta = await ctx.storage.getMeta("/s1/nonexistent");
        expect(nonExistentMeta).toEqual({});
      });
      test("lists and clears more than 1000 keys", async () => {
        const keys = Array.from({ length: 1001 }, (_, i) => `many:${i}`);
        await ctx.storage.setItems(keys.map((key) => ({ key, value: "x" })));

        expect(await ctx.storage.getKeys("many")).toHaveLength(keys.length);

        // The local R2 simulator does not enforce the bulk delete limit of 1000 keys
        const bucket = env.BUCKET as R2Bucket;
        const del = vi.fn((batch: string[]) => bucket.delete(batch));
        const driver = CloudflareR2Binding({
          base: "base",
          binding: {
            get: (key: string) => bucket.get(key),
            put: (key: string, value: string) => bucket.put(key, value),
            list: (options?: R2ListOptions) => bucket.list(options),
            delete: del,
          } as any,
        });
        await driver.clear!("many:", {});
        expect(del.mock.calls.map(([batch]) => batch.length)).toEqual([1000, 1]);
        expect(await ctx.storage.getKeys("many")).toEqual([]);
      });
      test("does not list or clear keys of sibling prefixes", async () => {
        const root = createStorage({ driver: CloudflareR2Binding({}) });
        await root.setItem("basement:a", "sibling");
        try {
          await ctx.storage.setItem("foo:a", "x");
          await ctx.storage.setItem("foobar:a", "x");

          expect(await ctx.storage.getKeys("foo")).toEqual(["foo:a"]);
          await ctx.driver.clear!("foo:", {});
          expect(await ctx.storage.getKeys()).toEqual(["foobar:a"]);

          expect(await ctx.storage.getKeys()).not.toContain("ment:a");

          await ctx.storage.clear();
          expect(await root.getItem("basement:a")).toBe("sibling");
        } finally {
          await root.removeItem("basement:a");
        }
      });
    },
  });
});
