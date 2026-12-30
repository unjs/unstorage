import { describe, expect, it } from "vitest";
import driver from "../../src/drivers/azure-cosmos.ts";
import { testDriver } from "./utils.ts";

describe.skip("drivers: azure-cosmos", () => {
  testDriver({
    driver: driver({
      endpoint: "COSMOS_DB_ENDPOINT",
      accountKey: "COSMOS_DB_KEY",
    }),
  });
});

describe("drivers: azure-cosmos dispose", () => {
  it("disposes the CosmosClient", async () => {
    let disposed = 0;
    class FakeCosmosClient {
      databases = {
        createIfNotExists: async () => ({
          database: {
            containers: {
              createIfNotExists: async () => ({
                container: {
                  item: () => ({ read: async () => ({ resource: null }) }),
                },
              }),
            },
          },
        }),
      };
      dispose() {
        disposed++;
      }
    }
    const d = driver({
      endpoint: "https://example.test",
      accountKey: "key",
      lib: { CosmosClient: FakeCosmosClient } as any,
    });
    await d.getItem!("x");
    await d.dispose!();
    expect(disposed).toBe(1);
  });
});
