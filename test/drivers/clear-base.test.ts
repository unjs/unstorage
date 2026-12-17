import { describe, expect, it } from "vitest";
import azureCosmos from "../../src/drivers/azure-cosmos.ts";
import azureStorageBlob from "../../src/drivers/azure-storage-blob.ts";
import azureStorageTable from "../../src/drivers/azure-storage-table.ts";
import mongodb from "../../src/drivers/mongodb.ts";

describe("drivers: clear(base) scoping", () => {
  it("mongodb only deletes keys under the base", async () => {
    const filters: unknown[] = [];
    const collection = {
      deleteMany: async (filter: unknown) => {
        filters.push(filter);
      },
    };
    class MongoClient {
      db() {
        return { collection: () => collection };
      }
    }
    const driver = mongodb({
      connectionString: "mongodb://localhost",
      lib: { MongoClient } as any,
    });
    await driver.clear!("users:", {});
    await driver.clear!("", {});
    expect(filters).toEqual([{ key: { $regex: "^users:" } }, {}]);
  });

  it("mongodb encodes a NUL byte in the base instead of passing it literally", async () => {
    const filters: unknown[] = [];
    const collection = {
      deleteMany: async (filter: unknown) => {
        filters.push(filter);
      },
      find: (filter: unknown) => {
        filters.push(filter);
        return {
          project: () => ({
            map: () => ({
              toArray: async () => [],
            }),
          }),
        };
      },
    };
    class MongoClient {
      db() {
        return { collection: () => collection };
      }
    }
    const driver = mongodb({
      connectionString: "mongodb://localhost",
      lib: { MongoClient } as any,
    });
    // MongoDB rejects a $regex containing a literal NUL byte, so the
    // pattern must carry the \x00 escape instead.
    await driver.getKeys!("users\0x", {});
    await driver.clear!("users\0x", {});
    expect(filters).toEqual([
      { key: { $regex: "^users\\x00x:" } },
      { key: { $regex: "^users\\x00x:" } },
    ]);
  });

  it("azure-cosmos queries only ids under the base", async () => {
    const queries: unknown[] = [];
    const deleted: string[] = [];
    const container = {
      items: {
        query: (query: any) => {
          queries.push(query);
          return {
            fetchAll: async () => ({ resources: [{ id: "users:1" }] }),
          };
        },
      },
      item: (id: string) => ({
        delete: async () => {
          deleted.push(id);
        },
      }),
    };
    class CosmosClient {
      databases = {
        createIfNotExists: async () => ({
          database: {
            containers: {
              createIfNotExists: async () => ({ container }),
            },
          },
        }),
      };
    }
    const driver = azureCosmos({
      endpoint: "https://example.documents.azure.com:443/",
      accountKey: "key",
      lib: { CosmosClient } as any,
    });
    await driver.clear!("users", {});
    expect(queries).toEqual([
      {
        query: "SELECT { id } from c WHERE STARTSWITH(c.id, @prefix)",
        parameters: [{ name: "@prefix", value: "users:" }],
      },
    ]);
    expect(deleted).toEqual(["users:1"]);
  });

  it("azure-storage-blob lists only blobs under the base", async () => {
    const listOptions: unknown[] = [];
    const deleted: string[] = [];
    const containerClient = {
      createIfNotExists: async () => {},
      listBlobsFlat: (options: unknown) => {
        listOptions.push(options);
        return {
          byPage: async function* () {
            yield { segment: { blobItems: [{ name: "users:1" }] } };
          },
        };
      },
      deleteBlob: async (name: string) => {
        deleted.push(name);
      },
    };
    const BlobServiceClient = {
      fromConnectionString: () => ({
        getContainerClient: () => containerClient,
      }),
    };
    const driver = azureStorageBlob({
      connectionString: "connection-string",
      lib: { BlobServiceClient } as any,
    });
    await driver.clear!("users:", {});
    expect(listOptions).toEqual([{ prefix: "users:" }]);
    expect(deleted).toEqual(["users:1"]);
  });

  it("azure-storage-table only deletes entities under the base", async () => {
    const deleted: string[] = [];
    const tableClient = {
      listEntities: () => ({
        byPage: async function* () {
          yield [
            { partitionKey: "unstorage", rowKey: "users:1" },
            { partitionKey: "unstorage", rowKey: "orders:1" },
            { partitionKey: "unstorage", rowKey: "users2:1" },
          ];
        },
      }),
      deleteEntity: async (_partitionKey: string, rowKey: string) => {
        deleted.push(rowKey);
      },
    };
    const TableClient = {
      fromConnectionString: () => tableClient,
    };
    const driver = azureStorageTable({
      accountName: "account",
      connectionString: "connection-string",
      lib: { TableClient } as any,
    });
    await driver.clear!("users", {});
    expect(deleted).toEqual(["users:1"]);
    expect(await driver.getKeys!("users", {})).toEqual(["users:1"]);
  });
});
