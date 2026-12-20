import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";

const rootDir = resolve(import.meta.dirname, "..");
const dtsFile = resolve(rootDir, "dist/index.d.mts");
const tscBin = resolve(rootDir, "node_modules/typescript/bin/tsc");

function runTsc(args: string[]): string {
  try {
    execFileSync(process.execPath, [tscBin, ...args], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    return "";
  } catch (error: any) {
    if (error.status === undefined) {
      throw error;
    }
    return `${error.stdout || ""}${error.stderr || ""}`;
  }
}

function checkFixture(source: string, tscArgs: string[], skipLibCheck = true): string {
  const tmpDir = mkdtempSync(join(rootDir, ".tmp-driver-types-"));
  const fixtureFile = join(tmpDir, "check.ts");
  try {
    writeFileSync(fixtureFile, source, "utf8");
    return runTsc([
      "--noEmit",
      "--ignoreConfig",
      "--strict",
      ...(skipLibCheck ? ["--skipLibCheck"] : []),
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      ...tscArgs,
      fixtureFile,
    ]);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

describe.skipIf(!existsSync(dtsFile))("dist type declarations", () => {
  it("dist/index.d.mts", () => {
    const output = runTsc([
      "--noEmit",
      "--ignoreConfig",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "--types",
      "",
      dtsFile,
    ]);
    const errors = output.split("\n").filter((line: string) => line.startsWith("dist/"));
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  it("cloudflare binding drivers work with DOM lib and @cloudflare/workers-types globals (dist)", () => {
    const output = checkFixture(
      `import type * as CF from "@cloudflare/workers-types";
import cloudflareKVBindingDriver from "../dist/drivers/cloudflare-kv-binding.mjs";
import cloudflareR2BindingDriver from "../dist/drivers/cloudflare-r2-binding.mjs";

declare const kvGlobal: KVNamespace;
declare const r2Global: R2Bucket;
declare const kvImported: CF.KVNamespace;
declare const r2Imported: CF.R2Bucket;

cloudflareKVBindingDriver({ binding: kvGlobal });
cloudflareKVBindingDriver({ binding: kvImported });
cloudflareR2BindingDriver({ binding: r2Global });
cloudflareR2BindingDriver({ binding: r2Imported });
`,
      ["--lib", "es2022,dom", "--types", "@cloudflare/workers-types"],
    );
    expect(output.trim(), output).toBe("");
  });

  it("cloudflare binding drivers do not require @cloudflare/workers-types in consumer scope (dist)", () => {
    const dtsOutput = runTsc([
      "--noEmit",
      "--ignoreConfig",
      "--strict",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "--types",
      "",
      resolve(rootDir, "dist/drivers/cloudflare-kv-binding.d.mts"),
      resolve(rootDir, "dist/drivers/cloudflare-r2-binding.d.mts"),
    ]);
    const dtsErrors = dtsOutput
      .split("\n")
      .filter((line: string) => line.startsWith("dist/") || line.startsWith("error TS"));
    expect(dtsErrors, dtsErrors.join("\n")).toHaveLength(0);

    const output = checkFixture(
      `import cloudflareKVBindingDriver from "../dist/drivers/cloudflare-kv-binding.mjs";
import cloudflareR2BindingDriver from "../dist/drivers/cloudflare-r2-binding.mjs";

cloudflareKVBindingDriver({ binding: "STORAGE" });
cloudflareR2BindingDriver({ binding: "BUCKET" });
`,
      ["--types", ""],
      false,
    );
    const fixtureErrors = output
      .split("\n")
      .filter(
        (line: string) =>
          line.startsWith("dist/") ||
          line.startsWith(".tmp-driver-types-") ||
          line.startsWith("error TS"),
      );
    expect(fixtureErrors, fixtureErrors.join("\n")).toHaveLength(0);
  });
});

describe("cloudflare binding driver types", () => {
  it("accepts global and imported KVNamespace and R2Bucket with DOM lib", () => {
    const output = checkFixture(
      `import type * as CF from "@cloudflare/workers-types";
import cloudflareKVBindingDriver from "../src/drivers/cloudflare-kv-binding.ts";
import cloudflareR2BindingDriver from "../src/drivers/cloudflare-r2-binding.ts";

declare const kvGlobal: KVNamespace;
declare const r2Global: R2Bucket;
declare const kvImported: CF.KVNamespace;
declare const r2Imported: CF.R2Bucket;

cloudflareKVBindingDriver({ binding: kvGlobal });
cloudflareKVBindingDriver({ binding: kvImported });
cloudflareR2BindingDriver({ binding: r2Global });
cloudflareR2BindingDriver({ binding: r2Imported });
`,
      [
        "--allowImportingTsExtensions",
        "--lib",
        "es2022,dom",
        "--types",
        "@cloudflare/workers-types",
      ],
    );
    expect(output.trim(), output).toBe("");
  });
});
