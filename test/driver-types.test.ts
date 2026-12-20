import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const rootDir = resolve(import.meta.dirname, "..");
const dtsFile = resolve(rootDir, "dist/index.d.mts");
const tsgo = resolve(rootDir, "node_modules/.bin/tsgo");
const tsc = resolve(rootDir, "node_modules/.bin/tsc");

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

  it("cloudflare binding drivers accept global KVNamespace and R2Bucket with DOM lib", () => {
    const dir = mkdtempSync(join(tmpdir(), "unstorage-cf-types-"));
    try {
      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            lib: ["ES2022", "DOM"],
            types: ["@cloudflare/workers-types"],
            typeRoots: [resolve(rootDir, "node_modules/@types"), resolve(rootDir, "node_modules")],
            paths: {
              "unstorage/drivers/*": [resolve(rootDir, "dist/drivers/*.d.mts")],
            },
            strict: true,
            skipLibCheck: true,
            noEmit: true,
          },
          files: ["repro.ts"],
        }),
      );
      writeFileSync(
        join(dir, "repro.ts"),
        [
          'import kvBinding from "unstorage/drivers/cloudflare-kv-binding";',
          'import r2Binding from "unstorage/drivers/cloudflare-r2-binding";',
          "declare const KV: KVNamespace;",
          "declare const BUCKET: R2Bucket;",
          "kvBinding({ binding: KV });",
          "r2Binding({ binding: BUCKET });",
        ].join("\n"),
      );
      let output = "";
      let failed = false;
      try {
        execFileSync(tsc, ["-p", dir], {
          cwd: rootDir,
          encoding: "utf8",
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (error: any) {
        failed = true;
        output = `${error.stdout || ""}${error.stderr || ""}`;
      }
      expect(failed, output).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
