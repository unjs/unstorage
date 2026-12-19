---
icon: material-symbols:cached-rounded
---

# LRU Cache

> Keeps cached data in memory using LRU Cache.

## Usage

**Driver name:** `lru-cache`

Keeps cached data in memory using [LRU Cache](https://www.npmjs.com/package/lru-cache).

Make sure to install the required dependency:

:pm-install{name="lru-cache"}

See [`lru-cache`](https://www.npmjs.com/package/lru-cache) for supported options.

By default, [`max`](https://www.npmjs.com/package/lru-cache#max) setting is set to `1000` items.

A default behavior for [`sizeCalculation`](https://www.npmjs.com/package/lru-cache#sizecalculation) option is implemented based on buffer size of both key and value.

```js
import { createStorage } from "unstorage";
import lruCacheDriver from "unstorage/drivers/lru-cache";

const storage = createStorage({
  driver: lruCacheDriver(),
});
```

Pass `ttl` in seconds to `setItem` or `setItemRaw` to override the default TTL for one item. A per-write `ttl` of `0` disables expiration for that item. The driver-level `ttl` option uses milliseconds, as specified by `lru-cache`.

```js
await storage.setItem("example", "value", { ttl: 60 });
```
