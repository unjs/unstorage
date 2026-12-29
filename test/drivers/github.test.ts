import { describe, it, expect, vi } from "vitest";
import driver from "../../src/drivers/github.ts";
import { createStorage } from "../../src/index.ts";

describe("drivers: github", () => {
  it("retries the git tree after a failed lookup", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          tree: [{ type: "blob", path: "file.txt", sha: "abc", mode: "100644", size: 1 }],
        }),
      );
    try {
      const d = driver({ repo: "example/repo", ttl: 0 });
      await expect(d.getKeys("", {})).rejects.toThrow("Failed to fetch git tree");
      expect(await d.getKeys("", {})).toEqual(["file.txt"]);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      fetch.mockRestore();
    }
  });

  const storage = createStorage({
    driver: driver({ repo: "unjs/unstorage", branch: "main", dir: "/" }),
  });

  it("can read a repository files", async () => {
    const keys = await storage.getKeys();
    expect(keys.length).toBeGreaterThan(10);
  });

  it("can check for a file presence", async () => {
    const hasPkg = await storage.hasItem("package.json");
    expect(hasPkg).toBe(true);
  });

  it("can read a json file content", async () => {
    const pkg = (await storage.getItem("package.json"))! as Record<string, unknown>;
    expect(pkg.name).toBe("unstorage");
  });

  it("can read an item metadata", async () => {
    const pkgMeta = (await storage.getMeta("package.json")) as {
      sha: string;
      mode: string;
      size: number;
    };
    expect(pkgMeta.sha.length > 0).toBe(true);
    expect(Number(pkgMeta.mode)).toBeGreaterThan(1000);
    expect(pkgMeta.size).toBeGreaterThan(1000);
  });
});
