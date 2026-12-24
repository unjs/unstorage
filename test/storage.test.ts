import { describe, it, expect, vi, beforeAll } from "vitest";
import { resolve } from "node:path";
import { createStorage, snapshot, restoreSnapshot, prefixStorage } from "../src/index.ts";
import memory from "../src/drivers/memory.ts";
import fs from "../src/drivers/fs.ts";
import localstorage from "../src/drivers/localstorage.ts";
import { serializeRaw } from "../src/_utils.ts";

const data = {
  "etc:conf": "test",
  "data:foo": 123,
};

describe("storage", () => {
  it("mount/unmount", async () => {
    const storage = createStorage().mount("/mnt", memory());
    await restoreSnapshot(storage, data, "mnt");
    expect(await snapshot(storage, "/mnt")).toMatchObject(data);
  });

  it("getMount and getMounts", () => {
    const storage = createStorage();

    storage.mount("/mnt", memory());

    storage.mount("cache", memory());
    storage.mount("cache:sub", memory());
    expect(storage.getMount("/cache:").base).toBe("cache:");
    expect(storage.getMount("/cache:foo").base).toBe("cache:");
    expect(storage.getMount("/cache:sub").base).toBe("cache:sub:");
    expect(storage.getMount("/cache:sub:foo").base).toBe("cache:sub:");

    expect(storage.getMounts("/cache").map((m) => m.base)).toMatchInlineSnapshot(`
        [
          "cache:sub:",
          "cache:",
        ]
      `);
    expect(storage.getMounts("/cache:sub").map((m) => m.base)).toMatchInlineSnapshot(`
        [
          "cache:sub:",
        ]
      `);
    expect(storage.getMounts("/cache:sub", { parents: true }).map((m) => m.base))
      .toMatchInlineSnapshot(`
      [
        "cache:sub:",
        "cache:",
        "",
      ]
    `);

    expect(storage.getMounts().map((m) => m.base)).toMatchInlineSnapshot(`
      [
        "cache:sub:",
        "cache:",
        "mnt:",
        "",
      ]
    `);
  });

  it("snapshot", async () => {
    const storage = createStorage();
    await restoreSnapshot(storage, data);
    expect(await snapshot(storage, "")).toMatchObject(data);
  });

  it("watch", async () => {
    const onChange = vi.fn();
    const storage = createStorage().mount("/mnt", memory());
    await storage.watch(onChange);
    await restoreSnapshot(storage, data, "mnt");
    expect(onChange).toHaveBeenCalledWith("update", "mnt:etc:conf");
    expect(onChange).toHaveBeenCalledWith("update", "mnt:data:foo");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("unwatch return", async () => {
    const onChange = vi.fn();
    const storage = createStorage().mount("/mnt", memory());
    const unwatch = await storage.watch(onChange);
    await storage.setItem("mnt:data:foo", 42);
    await unwatch();
    await storage.setItem("mnt:data:foo", 41);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("unwatch all", async () => {
    const onChange = vi.fn();
    const storage = createStorage().mount("/mnt", memory());
    await storage.watch(onChange);
    await storage.setItem("mnt:data:foo", 42);
    await storage.unwatch();
    await storage.setItem("mnt:data:foo", 41);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("mount overides", async () => {
    const mainStorage = memory();
    const storage = createStorage({ driver: mainStorage });
    await storage.setItem("/mnt/test.txt", "v1");
    await storage.setItem("/mnt/test.base.txt", "v1");

    const initialKeys = await storage.getKeys();
    expect(initialKeys).toMatchInlineSnapshot(`
      [
        "mnt:test.txt",
        "mnt:test.base.txt",
      ]
    `);

    storage.mount("/mnt", memory());
    await storage.setItem("/mnt/test.txt", "v2");

    await storage.setItem("/mnt/foo/test.txt", "v3");
    storage.mount("/mnt/foo", memory());
    expect(await storage.getItem("/mnt/foo/test.txt")).toBe(null);

    expect(await storage.getItem("/mnt/test.txt")).toBe("v2");
    expect(await storage.getKeys()).toMatchInlineSnapshot(`
      [
        "mnt:test.txt",
      ]
    `);

    await storage.clear("/mnt");
    await storage.unmount("/mnt");
    expect(await storage.getKeys()).toMatchObject(initialKeys);
    expect(await storage.getItem("/mnt/test.txt")).toBe("v1");
  });
});

describe("utils", () => {
  it("prefixStorage", async () => {
    const storage = createStorage();
    const pStorage = prefixStorage(storage, "foo");
    await pStorage.setItem("x", "bar");
    await pStorage.setItem("y", "baz");
    expect(await storage.getItem("foo:x")).toBe("bar");
    expect(await pStorage.getItem("x")).toBe("bar");
    expect(await pStorage.getKeys()).toStrictEqual(["x", "y"]);

    // Higher order storage
    const secondStorage = createStorage();
    secondStorage.mount("/mnt", storage);
    const mntStorage = prefixStorage(secondStorage, "mnt");

    expect(await mntStorage.getKeys()).toStrictEqual(["foo:x", "foo:y"]);
    // Get keys from sub-storage
    expect(await mntStorage.getKeys("foo")).toStrictEqual(["foo:x", "foo:y"]);
  });

  it("starts a new watch after unwatch during startup", async () => {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let emit: ((event: "update" | "remove", key: string) => void) | undefined;
    let starts = 0;
    const driver = {
      name: "slow",
      hasItem: async () => false,
      getItem: async () => null,
      getKeys: async () => [],
      async watch(cb: (event: "update" | "remove", key: string) => void) {
        starts++;
        await delay(50);
        emit = cb;
        return async () => {};
      },
    };
    const storage = createStorage({ driver });
    const first = storage.watch(() => {});
    await delay(10);
    await storage.unwatch();
    const events: string[] = [];
    await Promise.all([first, storage.watch((event, key) => events.push(`${event} ${key}`))]);
    emit?.("update", "x");
    expect(events).toEqual(["update x"]);
    expect(starts).toBe(2);
    await storage.unwatch();
  });

  it("closes a watcher that finishes starting after unwatch", async () => {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let open = 0;
    let notify: ((event: "update" | "remove", key: string) => void) | undefined;
    const driver = {
      name: "slow",
      hasItem: async () => false,
      getItem: async () => null,
      getKeys: async () => [],
      async watch(cb: (event: "update" | "remove", key: string) => void) {
        await delay(50);
        open++;
        notify = cb;
        return async () => {
          open--;
          if (notify === cb) {
            notify = undefined;
          }
        };
      },
    };
    const storage = createStorage({ driver });
    const staleCb = vi.fn();
    const first = storage.watch(staleCb);
    // Call unwatch immediately before startup has set context.watching
    await storage.unwatch();
    await first;
    await delay(80);
    expect(open).toBe(0);

    // Ensure stale callback from the stopped session was not registered
    const activeCb = vi.fn();
    await storage.watch(activeCb);
    notify?.("update", "k");
    expect(staleCb).not.toHaveBeenCalled();
    expect(activeCb).toHaveBeenCalledTimes(1);
    await storage.unwatch();
  });

  it("does not leave watchers active when disposed during watch startup", async () => {
    const listeners = new Set<unknown>();
    const win = {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        key: () => null,
        length: 0,
      },
      addEventListener: (_type: string, listener: unknown) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: unknown) => {
        listeners.delete(listener);
      },
    };
    const storage = createStorage({
      driver: localstorage({ window: win as any }),
    });

    const pending = storage.watch(() => {});
    await storage.dispose();
    await pending;
    expect(listeners.size).toBe(0);

    // Watching again after disposal still starts normally.
    await storage.watch(() => {});
    expect(listeners.size).toBe(1);
    await storage.unwatch();
    await storage.dispose();
    expect(listeners.size).toBe(0);
  });

  it("prefixStorage watch strips base from callback key", async () => {
    const storage = createStorage();
    const pStorage = prefixStorage(storage, "foo");
    const onChange = vi.fn();

    await pStorage.watch(onChange);
    await pStorage.setItem("x", "bar");
    await storage.setItem("foo:y", "baz");
    await storage.setItem("bar:x", "ignored");
    await pStorage.removeItem("x");

    expect(onChange).toHaveBeenCalledWith("update", "x");
    expect(onChange).toHaveBeenCalledWith("update", "y");
    expect(onChange).toHaveBeenCalledWith("remove", "x");
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("stringify", () => {
    const storage = createStorage();
    expect(async () => await storage.setItem("foo", [])).not.toThrow();
  });

  it("has aliases", async () => {
    const storage = createStorage();

    await storage.setItem("foo", "bar");
    expect(await storage.has("foo")).toBe(true);
    expect(await storage.get("foo")).toBe("bar");
    expect(await storage.keys()).toEqual(["foo"]);
    await storage.del("foo");
    expect(await storage.has("foo")).toBe(false);
    await storage.setItem("bar", "baz");
    await storage.remove("bar");
    expect(await storage.has("bar")).toBe(false);
  });
});

describe("Regression", () => {
  it("setItems doeesn't upload twice", async () => {
    /**
     * https://github.com/unjs/unstorage/pull/392
     */

    const setItem = vi.fn();
    const setItems = vi.fn();

    const driver = memory();
    const storage = createStorage({
      driver: {
        ...driver,
        setItem: (...args) => {
          setItem(...args);
          return driver.setItem?.(...args);
        },
        setItems: (...args) => {
          setItems(...args);
          return driver.setItems?.(...args);
        },
      },
    });

    await storage.setItems([{ key: "foo.txt", value: "bar" }]);
    expect(setItem).toHaveBeenCalledTimes(0);
    expect(setItems).toHaveBeenCalledTimes(1);
  });

  it("prefixed storage supports aliases", async () => {
    const storage = createStorage();
    const pStorage = prefixStorage(storage, "foo");

    await pStorage.set("x", "foo");
    await pStorage.set("y", "bar");

    expect(await pStorage.get("x")).toBe("foo");
    expect(await pStorage.get("x")).toBe("foo");
    expect(await pStorage.has("x")).toBe(true);
    expect(await pStorage.get("y")).toBe("bar");

    expect(await pStorage.keys()).toStrictEqual(["x", "y"]);

    await pStorage.del("x");
    expect(await pStorage.has("x")).toBe(false);

    await pStorage.remove("y");
    expect(await pStorage.has("y")).toBe(false);
  });

  it("getKeys supports maxDepth with mixed native support", async () => {
    const base = resolve(__dirname, "tmp/fs");
    const mainStorage = memory();
    const secondaryStorage = fs({ base });
    const storage = createStorage({ driver: mainStorage });

    storage.mount("/storage_b", secondaryStorage);

    try {
      await storage.setItem("/storage_a/file_depth1", "contents");
      await storage.setItem("/storage_a/depth1/file_depth2", "contents");
      await storage.setItem("/storage_b/file_depth1", "contents");
      await storage.setItem("/storage_b/depth1/file_depth2", "contents");

      const keys = await storage.getKeys(undefined, { maxDepth: 1 });

      expect(keys.sort()).toMatchObject(["storage_a:file_depth1", "storage_b:file_depth1"]);
    } finally {
      await storage.clear();
    }
  });

  it("prefixStorage getItems to not returns null (issue #396)", async () => {
    const storage = createStorage();
    await storage.setItem("namespace:key", "value");

    const plainResult = await storage.getItems(["namespace:key"]);
    expect(plainResult).toEqual([{ key: "namespace:key", value: "value" }]);

    const prefixed = prefixStorage(storage, "namespace");

    const prefixedResult = await prefixed.getItems(["key"]);
    expect(prefixedResult).toEqual([{ key: "key", value: "value" }]);
  });

  it("prefixStorage setItems works correctly (related to issue #396)", async () => {
    const storage = createStorage();

    const prefixed = prefixStorage(storage, "namespace");

    await prefixed.setItems([
      { key: "key1", value: "value1" },
      { key: "key2", value: "value2" },
    ]);

    const plainResult = await storage.getItems(["namespace:key1", "namespace:key2"]);
    expect(plainResult).toEqual([
      { key: "namespace:key1", value: "value1" },
      { key: "namespace:key2", value: "value2" },
    ]);

    const prefixedResult = await prefixed.getItems(["key1", "key2"]);
    expect(prefixedResult).toEqual([
      { key: "key1", value: "value1" },
      { key: "key2", value: "value2" },
    ]);
  });
});

describe("get() with type option", () => {
  const storage = createStorage();

  it("should get JSON object with type=json", async () => {
    const obj = { foo: "bar", num: 42 };
    await storage.setItem("json-key", obj);
    const result = await storage.get("json-key", { type: "json" });
    expect(result).toEqual(obj);
  });

  it("should get bare stored values with type=json", async () => {
    // Values are stored with `stringify()` which keeps strings bare (not JSON quoted)
    await storage.setItem("bare-string-key", "hello world");
    expect(await storage.get("bare-string-key", { type: "json" })).toBe("hello world");

    await storage.setItem("bare-number-key", 42);
    expect(await storage.get("bare-number-key", { type: "json" })).toBe(42);
  });

  it("should get string with type=text", async () => {
    await storage.setItem("text-key", "hello world");
    const result = await storage.get("text-key", { type: "text" });
    expect(result).toBe("hello world");
  });

  it("should get bytes with type=bytes", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await storage.setItemRaw("bytes-key", bytes);
    const result = await storage.get("bytes-key", { type: "bytes" });
    const len = result?.length || result?.byteLength;
    expect(len).toBe(4);
  });

  it("should get bytes with type=stream", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await storage.setItemRaw("stream-key", bytes);
    const result = await storage.get("stream-key", { type: "stream" });
    expect(result).toBeInstanceOf(ReadableStream);
    const reader = result?.getReader();
    if (!reader) {
      throw new Error("Reader is not defined");
    }
    const { done, value } = await reader.read();
    expect(done).toBe(false);
    expect(value).toEqual(bytes);
    const len = value?.length || value?.byteLength;
    expect(len).toBe(4);

    const { done: doneAfter, value: valueAfter } = await reader.read();
    expect(doneAfter).toBe(true);
    expect(valueAfter).toBeUndefined();
  });

  it("should get bytes with type=blob", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await storage.setItemRaw("blob-key", bytes);
    const result = await storage.get("blob-key", { type: "blob" });
    expect(result).toBeInstanceOf(Blob);
    const arrayBuffer = await result?.arrayBuffer();
    expect(new Uint8Array(arrayBuffer || [])).toEqual(bytes);
  });
});

describe("get() raw value normalization", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);

  const rawStorage = (value: unknown) =>
    createStorage({
      driver: {
        name: "raw-test",
        hasItem: () => true,
        getItem: () => null,
        getItemRaw: () => value,
        getKeys: () => [],
      },
    });

  const rawValues: Record<string, () => unknown> = {
    Uint8Array: () => bytes.slice(),
    Buffer: () => Buffer.from(bytes),
    ArrayBuffer: () => bytes.slice().buffer,
    DataView: () => new DataView(bytes.slice().buffer),
    Blob: () => new Blob([bytes]),
    ReadableStream: () => new Blob([bytes]).stream(),
    Response: () => new Response(bytes),
    AsyncIterable: () => ({
      async *[Symbol.asyncIterator]() {
        yield bytes.slice(0, 2);
        yield bytes.slice(2);
      },
    }),
  };

  for (const [name, createValue] of Object.entries(rawValues)) {
    it(`normalizes ${name}`, async () => {
      expect(await rawStorage(createValue()).getItem("key", { type: "bytes" })).toEqual(bytes);

      const blob = await rawStorage(createValue()).getItem("key", { type: "blob" });
      expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);

      const stream = await rawStorage(createValue()).getItem("key", { type: "stream" });
      expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(bytes);
    });
  }

  it("normalizes strings as utf-8", async () => {
    expect(await rawStorage("héllo").getItem("key", { type: "bytes" })).toEqual(
      new TextEncoder().encode("héllo"),
    );
  });

  it("passes streams and blobs through", async () => {
    const stream = new Blob([bytes]).stream();
    expect(await rawStorage(stream).getItem("key", { type: "stream" })).toBe(stream);

    const blob = new Blob([bytes]);
    expect(await rawStorage(blob).getItem("key", { type: "blob" })).toBe(blob);
  });

  it("decodes base64 values from drivers without getItemRaw", async () => {
    const storage = createStorage({
      driver: {
        name: "raw-test",
        hasItem: () => true,
        getItem: () => "base64:AQIDBA==",
        getKeys: () => [],
      },
    });
    expect(await storage.getItem("key", { type: "bytes" })).toEqual(bytes);
  });

  it("returns null for missing values", async () => {
    for (const type of ["text", "json", "bytes", "blob", "stream"] as const) {
      expect(await rawStorage(null).getItem("key", { type })).toBe(null);
    }
  });

  it("reads plain values as their text", async () => {
    // Driver without `getItemRaw`, keeping values as-is
    const nativeStorage = (value: any) =>
      createStorage({
        driver: {
          name: "native-test",
          hasItem: () => true,
          getItem: () => value,
          getKeys: () => [],
        },
      });

    const plainValues: [unknown, string][] = [
      [true, "true"],
      [false, "false"],
      [0, "0"],
      [{ foo: "bar" }, '{"foo":"bar"}'],
      [[1, 2], "[1,2]"],
    ];
    for (const [value, text] of plainValues) {
      expect(await nativeStorage(value).getItem("key", { type: "text" })).toBe(text);

      const expected = new TextEncoder().encode(text);
      for (const storage of [rawStorage(value), nativeStorage(value)]) {
        expect(await storage.getItem("key", { type: "bytes" })).toEqual(expected);

        const blob = await storage.getItem("key", { type: "blob" });
        expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(expected);

        const stream = await storage.getItem("key", { type: "stream" });
        expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(expected);
      }
    }
  });

  it("throws for unsupported values", async () => {
    await expect(rawStorage(new Map()).getItem("key", { type: "bytes" })).rejects.toThrow(
      /Cannot convert `Map` to bytes/,
    );
  });

  it("releases the reader lock when reading throws", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue({ not: "bytes" });
        controller.close();
      },
    });

    await expect(rawStorage(stream).getItem("key", { type: "bytes" })).rejects.toThrow(
      /Cannot convert `Object` to bytes/,
    );
    expect(stream.locked).toBe(false);
  });
});

describe("get() text and json of raw values", () => {
  const text = "hello wörld";
  const bytes = new TextEncoder().encode(text);

  it("decodes base64 values from drivers that store strings", async () => {
    const storage = createStorage({
      driver: {
        name: "string-only",
        hasItem: () => true,
        getItem: () => serializeRaw(bytes),
        getKeys: () => [],
      },
    });

    // Sanity check: the driver really does hold a `base64:` wrapped value
    expect(await storage.getItem("key")).toBe(`base64:${Buffer.from(bytes).toString("base64")}`);

    expect(await storage.getItem("key", { type: "text" })).toBe(text);
    expect(await storage.getItem("key", { type: "json" })).toBe(text);
  });

  it("decodes binary values from drivers that store them natively", async () => {
    // The memory driver keeps the `Uint8Array` given to `setItemRaw` as-is
    const storage = createStorage();
    await storage.setItemRaw("key", bytes);

    expect(await storage.getItem("key", { type: "text" })).toBe(text);
    expect(await storage.getItem("key", { type: "json" })).toBe(text);
  });

  it("parses json stored as raw bytes", async () => {
    const storage = createStorage();
    await storage.setItemRaw("key", new TextEncoder().encode('{"foo":"bar"}'));

    expect(await storage.getItem("key", { type: "json" })).toEqual({ foo: "bar" });
    expect(await storage.getItem("key", { type: "text" })).toBe('{"foo":"bar"}');
  });

  it("leaves plain values untouched", async () => {
    const storage = createStorage();
    await storage.setItem("text-key", "base64 is not a prefix here");
    await storage.setItem("json-key", { foo: "bar" });

    expect(await storage.getItem("text-key", { type: "text" })).toBe("base64 is not a prefix here");
    expect(await storage.getItem("json-key", { type: "json" })).toEqual({ foo: "bar" });
  });

  it("keeps the default behavior of returning raw values as-is", async () => {
    const storage = createStorage();
    await storage.setItemRaw("key", bytes);
    expect(await storage.getItem("key")).toEqual(bytes);
  });
});

describe("getItems() with type option", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);

  // The memory driver has no `getItems`, this one exercises the batch path.
  const batchDriver = () => {
    const data = new Map<string, any>();
    return {
      name: "batch-test",
      hasItem: (key: string) => data.has(key),
      getItem: (key: string) => data.get(key) ?? null,
      getItemRaw: (key: string) => data.get(key) ?? null,
      getItems: (items: { key: string }[]) =>
        items.map((item) => ({ key: item.key, value: data.get(item.key) ?? null })),
      setItem: (key: string, value: string) => void data.set(key, value),
      setItemRaw: (key: string, value: any) => void data.set(key, value),
      getKeys: () => [...data.keys()],
    };
  };

  const drivers = { "without driver.getItems": undefined, "with driver.getItems": batchDriver() };

  for (const [name, driver] of Object.entries(drivers)) {
    describe(name, () => {
      const storage = createStorage({ driver });
      const valueOf = (results: { key: string; value: unknown }[], key: string): any =>
        results.find((r) => r.key === key)?.value;

      beforeAll(async () => {
        await storage.setItem("text-key", "hello world");
        await storage.setItem("json-key", { foo: "bar" });
        await storage.setItemRaw("bytes-key", bytes);
      });

      it("applies type from commonOptions", async () => {
        expect(await storage.getItems(["text-key", "json-key"], { type: "text" })).toEqual([
          { key: "text-key", value: "hello world" },
          { key: "json-key", value: '{"foo":"bar"}' },
        ]);

        expect(await storage.getItems(["json-key", "text-key"], { type: "json" })).toEqual([
          { key: "json-key", value: { foo: "bar" } },
          { key: "text-key", value: "hello world" },
        ]);

        const asBytes = await storage.getItems(["bytes-key"], { type: "bytes" });
        expect(valueOf(asBytes, "bytes-key")).toEqual(bytes);
      });

      it("applies type from per-item options", async () => {
        const results = await storage.getItems([
          { key: "text-key", options: { type: "text" } },
          { key: "json-key", options: { type: "json" } },
          { key: "bytes-key", options: { type: "bytes" } },
        ]);
        expect(results).toHaveLength(3);
        expect(valueOf(results, "text-key")).toBe("hello world");
        expect(valueOf(results, "json-key")).toEqual({ foo: "bar" });
        expect(valueOf(results, "bytes-key")).toEqual(bytes);
      });

      it("lets per-item options override commonOptions", async () => {
        const results = await storage.getItems(
          ["json-key", { key: "bytes-key", options: { type: "blob" } }],
          { type: "text" },
        );
        expect(valueOf(results, "json-key")).toBe('{"foo":"bar"}');
        const blob = valueOf(results, "bytes-key");
        expect(blob).toBeInstanceOf(Blob);
        expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
      });

      it("keeps the default behavior without a type", async () => {
        expect(await storage.getItems(["text-key", "json-key"])).toEqual([
          { key: "text-key", value: "hello world" },
          { key: "json-key", value: { foo: "bar" } },
        ]);
      });

      it("returns null for missing keys", async () => {
        for (const type of ["text", "json", "bytes", "blob", "stream"] as const) {
          expect(await storage.getItems(["missing-key"], { type })).toEqual([
            { key: "missing-key", value: null },
          ]);
        }
      });

      it("keeps the input order when raw and plain types are mixed", async () => {
        const results = await storage.getItems([
          "text-key",
          { key: "bytes-key", options: { type: "bytes" } },
          "json-key",
          { key: "bytes-key", options: { type: "blob" } },
        ]);
        expect(results.map((r) => r.key)).toEqual([
          "text-key",
          "bytes-key",
          "json-key",
          "bytes-key",
        ]);
        expect(results[1]!.value).toEqual(bytes);
        expect(results[3]!.value).toBeInstanceOf(Blob);
      });
    });
  }
});

describe("getItems() with drivers that normalize keys", () => {
  const storage = createStorage({
    driver: {
      name: "normalizing",
      hasItem: () => true,
      getItem: () => ({ foo: "bar" }),
      // Echoes back a key that is not exactly the one it was given
      getItems: (items) =>
        items.map((item) => ({ key: item.key.toUpperCase(), value: { foo: "bar" } })),
      getKeys: () => [],
    },
  });

  it("still applies the type from commonOptions", async () => {
    expect(await storage.getItems(["a"], { type: "text" })).toEqual([
      { key: "A", value: '{"foo":"bar"}' },
    ]);
  });
});

describe("invalid keys", () => {
  // An empty key would reach the driver's root (e.g. the item named `base`)
  // and `.` / `..` segments could escape it
  const createSpyStorage = () => {
    const calls: unknown[] = [];
    const driver = new Proxy(memory(), {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function"
          ? (...args: unknown[]) => {
              calls.push(args[0]);
              return value.apply(target, args);
            }
          : value;
      },
    });
    return { storage: createStorage({ driver }), calls };
  };

  const emptyKeys = ["", ":", "/", "?x", ":?x", "::"];
  const dotKeys = [".", "..", "a:..", "../a", "a/./b", String.raw`a\..\b`];

  it.each([...emptyKeys, ...dotKeys])("rejects item operations with key %j", async (key) => {
    const { storage, calls } = createSpyStorage();
    const invalid = "Invalid key";
    await expect(storage.hasItem(key)).rejects.toThrow(invalid);
    await expect(storage.getItem(key)).rejects.toThrow(invalid);
    await expect(storage.getItemRaw(key)).rejects.toThrow(invalid);
    await expect(storage.setItem(key, "x")).rejects.toThrow(invalid);
    await expect(storage.setItem(key, undefined as any)).rejects.toThrow(invalid);
    await expect(storage.setItemRaw(key, "x")).rejects.toThrow(invalid);
    await expect(storage.removeItem(key)).rejects.toThrow(invalid);
    await expect(storage.getMeta(key)).rejects.toThrow(invalid);
    await expect(storage.setMeta(key, {})).rejects.toThrow(invalid);
    await expect(storage.removeMeta(key)).rejects.toThrow(invalid);
    await expect(storage.getItems(["a", key])).rejects.toThrow(invalid);
    await expect(
      storage.setItems([
        { key: "a", value: "x" },
        { key, value: "x" },
      ]),
    ).rejects.toThrow(invalid);
    expect(calls).toEqual([]);
  });

  it.each(dotKeys)("rejects base %j", async (base) => {
    const { storage, calls } = createSpyStorage();
    await expect(storage.getKeys(base)).rejects.toThrow("Invalid base");
    await expect(storage.clear(base)).rejects.toThrow("Invalid base");
    expect(() => storage.mount(base, memory())).toThrow("Invalid base");
    expect(calls).toEqual([]);
  });

  it("allows dots that are not whole segments", async () => {
    const { storage } = createSpyStorage();
    const keys = ["...", ".a", "a.", "a..b", "a:.b:c.."];
    for (const key of keys) {
      await storage.setItem(key, "x");
      expect(await storage.getItem(key)).toBe("x");
    }
    expect((await storage.getKeys()).sort()).toEqual([...keys].sort());
    expect(await storage.getKeys(".a")).toEqual([]);
  });

  it("still lists and clears with an empty base", async () => {
    const { storage } = createSpyStorage();
    await storage.setItem("a:b", "x");
    expect(await storage.getKeys("")).toEqual(["a:b"]);
    await storage.clear("");
    expect(await storage.getKeys()).toEqual([]);
  });

  it.each(emptyKeys)("prefixStorage does not reach the parent item with key %j", async (key) => {
    const storage = createStorage();
    await storage.setItem("tenant1", "parent");
    const pStorage = prefixStorage(storage, "tenant1");
    const invalid = "Invalid key";
    await expect(pStorage.getItem(key)).rejects.toThrow(invalid);
    await expect(pStorage.get(key)).rejects.toThrow(invalid);
    await expect(pStorage.hasItem(key)).rejects.toThrow(invalid);
    await expect(pStorage.setItem(key, "x")).rejects.toThrow(invalid);
    await expect(pStorage.removeItem(key)).rejects.toThrow(invalid);
    await expect(pStorage.del(key)).rejects.toThrow(invalid);
    await expect(pStorage.getItems([key])).rejects.toThrow(invalid);
    await expect(pStorage.setItems([{ key, value: "x" }])).rejects.toThrow(invalid);
    expect(await storage.getItem("tenant1")).toBe("parent");
    // Listing the namespace still works
    expect(await pStorage.getKeys(key.startsWith("?") ? "" : key)).toEqual([]);
  });

  it.each(["alice?x", "alice?", "?alice", "users:alice?:x"])(
    "prefixStorage rejects base %j",
    (base) => {
      expect(() => prefixStorage(createStorage(), base)).toThrow("Invalid base");
    },
  );
});
