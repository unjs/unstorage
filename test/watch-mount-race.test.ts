import { describe, expect, it } from "vitest";
import { createStorage } from "../src/index.ts";
import memory from "../src/drivers/memory.ts";

function delayedWatchDriver() {
  let closed = false;
  let started = false;
  const driver = memory();
  driver.watch = async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    started = true;
    return () => {
      closed = true;
    };
  };
  return {
    driver,
    get closed() {
      return closed;
    },
    get started() {
      return started;
    },
  };
}

describe("watch mount race", () => {
  it("unmount closes a watcher that is still starting", async () => {
    const storage = createStorage();
    await storage.watch(() => {});
    const mounted = delayedWatchDriver();
    storage.mount("files", mounted.driver);
    await storage.unmount("files");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(mounted.started).toBe(true);
    expect(mounted.closed).toBe(true);
  });

  it("unwatch closes a watcher that is still starting", async () => {
    const storage = createStorage();
    await storage.watch(() => {});
    const mounted = delayedWatchDriver();
    storage.mount("files", mounted.driver);
    await storage.unwatch();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(mounted.started).toBe(true);
    expect(mounted.closed).toBe(true);
  });
});
