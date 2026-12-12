import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import CloudflareKVBinding from "../src/drivers/cloudflare-kv-binding.ts";
import CloudflareR2Binding from "../src/drivers/cloudflare-r2-binding.ts";

const rootDir = resolve(import.meta.dirname, "..");
const dtsFile = resolve(rootDir, "dist/index.d.mts");
const tsgo = resolve(rootDir, "node_modules/.bin/tsgo");

describe.skipIf(!existsSync(dtsFile))("dist type declarations", () => {
  it("dist/index.d.mts", () => {
    let output = "";
    try {
      execFileSync(
        tsgo,
        [
          "--noEmit",
          "--ignoreConfig",
          "--module",
          "nodenext",
          "--moduleResolution",
          "nodenext",
          "--types",
          "",
          dtsFile,
        ],
        {
          cwd: rootDir,
          encoding: "utf8",
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
    } catch (error: any) {
      output = error.stdout || error.stderr || "";
    }
    const errors = output.split("\n").filter((line: string) => line.startsWith("dist/"));
    expect(errors, errors.join("\n")).toHaveLength(0);
  });
});

describe("cloudflare binding structural types", () => {
  // Bindings typed through the global form of @cloudflare/workers-types are
  // rejected by the module form when the DOM lib is loaded (#858), so the
  // drivers accept a structural subset instead of the full namespace types.
  it("accepts a minimal KVNamespace-like binding", async () => {
    const store = new Map<string, string>();
    const driver = CloudflareKVBinding({
      binding: {
        get: async (key: string) => store.get(key) ?? null,
        put: async (key: string, value: string) => {
          store.set(key, value);
        },
        delete: async (key: string) => {
          store.delete(key);
        },
        list: async () => ({
          keys: [...store.keys()].map((name) => ({ name })),
          list_complete: true,
        }),
      },
    });
    await driver.setItem!("a", "1", {});
    expect(await driver.getItem("a", {})).toBe("1");
    expect(await driver.getKeys("", {})).toEqual(["a"]);
  });

  it("accepts a minimal R2Bucket-like binding", async () => {
    const store = new Map<string, string>();
    const driver = CloudflareR2Binding({
      binding: {
        head: async (key: string) =>
          store.has(key)
            ? { key, size: store.get(key)!.length, etag: "etag", uploaded: new Date() }
            : null,
        get: async (key: string) =>
          store.has(key)
            ? {
                key,
                size: store.get(key)!.length,
                etag: "etag",
                uploaded: new Date(),
                body: store.get(key),
                text: async () => store.get(key)!,
                arrayBuffer: async () => new TextEncoder().encode(store.get(key)).buffer,
                blob: async () => new Blob([store.get(key)!]),
              }
            : null,
        put: async (key: string, value: unknown) => {
          store.set(key, String(value));
        },
        delete: async (keys: string | string[]) => {
          for (const key of [keys].flat()) {
            store.delete(key);
          }
        },
        list: async () => ({ objects: [...store.keys()].map((key) => ({ key })) }),
      },
    });
    await driver.setItem!("a", "1", {});
    expect(await driver.getItem("a", {})).toBe("1");
    expect(await driver.getKeys("", {})).toEqual(["a"]);
  });
});
