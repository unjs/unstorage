import { describe, expect, beforeAll, afterAll, test } from "vitest";
import driver from "../../src/drivers/azure-storage-blob.ts";
import { testDriver } from "./utils.ts";
import { AccountSASPermissions, BlobServiceClient } from "@azure/storage-blob";
import { ChildProcess, exec, spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { getRandomPort, waitForPort } from "get-port-please";
import { createStorage } from "../../src/index.ts";

test("drivers: azure-storage-blob uses hierarchical names only when enabled", async () => {
  const port = await getRandomPort("127.0.0.1");
  const accountName = "testaccount";
  const accountKey = Buffer.alloc(32, 1).toString("base64");
  const connectionString =
    `DefaultEndpointsProtocol=http;AccountName=${accountName};AccountKey=${accountKey};` +
    `BlobEndpoint=http://127.0.0.1:${port}/${accountName};`;
  const azurite = spawn(
    process.execPath,
    [
      createRequire(import.meta.url).resolve("azurite/dist/src/blob/main.js"),
      "--blobHost",
      "127.0.0.1",
      "--blobPort",
      String(port),
      "--inMemoryPersistence",
      "--disableTelemetry",
      "--skipApiVersionCheck",
      "--silent",
    ],
    { env: { ...process.env, AZURITE_ACCOUNTS: `${accountName}:${accountKey}` }, stdio: "inherit" },
  );
  const exited = once(azurite, "exit");
  try {
    await Promise.race([
      waitForPort(port, { host: "127.0.0.1", retries: 80, delay: 100 }),
      exited.then(([code]) => {
        throw new Error(`Azurite exited before startup (code ${code})`);
      }),
    ]);
    const client = BlobServiceClient.fromConnectionString(connectionString);
    const container = client.getContainerClient("unstorage");
    await container.createIfNotExists();
    const flat = createStorage({ driver: driver({ connectionString }) });
    const nested = createStorage({
      driver: driver({ connectionString, useHierarchicalKeys: true }),
    });
    const key = "reports:2026:jan.txt";
    const blobName = "reports/2026/jan.txt";
    const contents = Buffer.from("January report");

    await flat.setItem(key, "legacy");
    await nested.setItemRaw(blobName, contents);

    expect(await container.getBlockBlobClient(key).exists()).toBe(true);
    expect(await container.getBlockBlobClient(blobName).exists()).toBe(true);
    expect(await flat.getItem(key)).toBe("legacy");
    expect(await nested.hasItem(key)).toBe(true);
    expect(await nested.getItem(key)).toBe("January report");
    expect(await nested.getItemRaw(key)).toEqual(contents);
    expect((await nested.getMeta(key)).mtime).toBeInstanceOf(Date);
    expect(await nested.getKeys("reports")).toEqual([key]);

    await nested.removeItem(key);
    expect(await container.getBlockBlobClient(blobName).exists()).toBe(false);
    expect(await flat.getItem(key)).toBe("legacy");
    expect(await nested.getKeys("reports")).toEqual([]);
  } finally {
    azurite.kill();
    await exited;
  }
}, 20_000);

describe.skip("drivers: azure-storage-blob", () => {
  let azuriteProcess: ChildProcess;
  let sasUrl: string;
  beforeAll(async () => {
    azuriteProcess = exec("pnpm exec azurite-blob --silent");
    const client = BlobServiceClient.fromConnectionString("UseDevelopmentStorage=true;");
    const containerClient = client.getContainerClient("unstorage");
    await containerClient.createIfNotExists();
    sasUrl = client.generateAccountSasUrl(
      new Date(Date.now() + 1000 * 60),
      AccountSASPermissions.from({ read: true, list: true, write: true }),
    );
  });
  afterAll(() => {
    azuriteProcess.kill(9);
  });
  testDriver({
    driver: driver({
      connectionString: "UseDevelopmentStorage=true;",
      accountName: "devstoreaccount1",
    }),
    additionalTests() {
      test("no empty account name", async () => {
        const invalidStorage = createStorage({
          driver: driver({
            accountKey: "UseDevelopmentStorage=true",
          } as any),
        });
        await expect(async () => await invalidStorage.hasItem("test")).rejects.toThrowError(
          "missing accountName",
        );
      });
      test("sas key", async ({ skip }) => {
        if (
          !process.env.AZURE_STORAGE_BLOB_SAS_KEY ||
          !process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME
        ) {
          skip();
        }
        const storage = createStorage({
          driver: driver({
            sasKey: process.env.AZURE_STORAGE_BLOB_SAS_KEY,
            accountName: process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME,
            containerName: "unstorage",
          }),
        });
        await storage.getKeys();
      });
      test("sas url", async () => {
        const storage = createStorage({
          driver: driver({
            sasUrl,
            containerName: "unstorage",
          }),
        });
        await storage.getKeys();
      });
      test("account key", async ({ skip }) => {
        if (
          !process.env.AZURE_STORAGE_BLOB_ACCOUNT_KEY ||
          !process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME
        ) {
          skip();
        }
        const storage = createStorage({
          driver: driver({
            accountName: process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME,
            accountKey: process.env.AZURE_STORAGE_BLOB_ACCOUNT_KEY,
          }),
        });
        await storage.getKeys();
      });
      test("use DefaultAzureCredential", async ({ skip }) => {
        if (!process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME) {
          skip();
        }
        const storage = createStorage({
          driver: driver({
            accountName: process.env.AZURE_STORAGE_BLOB_ACCOUNT_NAME,
            containerName: "unstorage",
          }),
        });
        await storage.getKeys();
      });
    },
  });
});
