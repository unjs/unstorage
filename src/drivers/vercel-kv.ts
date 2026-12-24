import { type RedisConfigNodejs, Redis } from "@upstash/redis";

import {
  defineDriver,
  normalizeKey,
  joinKeys,
  createError,
  escapeRedisGlob,
} from "./utils";

/**
 * @deprecated `@vercel/kv` is deprecated. Use the `upstash` driver (`unstorage/drivers/upstash`) instead.
 */
export interface VercelKVOptions extends Partial<RedisConfigNodejs> {
  /**
   * Optional prefix to use for all keys. Can be used for namespacing.
   */
  base?: string;

  /**
   * Optional flag to customize environment variable prefix (Default is `KV`). Set to `false` to disable env inference for `url` and `token` options
   */
  env?: false | string;

  /**
   * Default TTL for all items in seconds.
   */
  ttl?: number;

  /**
   * How many keys to scan at once.
   *
   * [redis documentation](https://redis.io/docs/latest/commands/scan/#the-count-option)
   */
  scanCount?: number;
}

const DRIVER_NAME = "vercel-kv";

/**
 * @deprecated `@vercel/kv` is deprecated. Use the `upstash` driver (`unstorage/drivers/upstash`) instead.
 */
export default defineDriver<VercelKVOptions, Redis>((opts = {}) => {
  const base = normalizeKey(opts?.base);
  const r = (...keys: string[]) => joinKeys(base, ...keys);
  const m = (base?: string) => {
    // Match all keys under base (escaped so it is not interpreted as a glob)
    const prefix = r(base || "");
    return prefix ? `${escapeRedisGlob(prefix)}:*` : "*";
  };

  let _client: Redis;
  const getClient = () => {
    if (!_client) {
      const envPrefix =
        typeof process !== "undefined" && opts.env !== false
          ? `${opts.env || "KV"}_`
          : "";
      let url = opts.url;
      if (!url) {
        const envName = envPrefix + "REST_API_URL";
        if (envPrefix && process.env[envName]) {
          url = process.env[envName];
        } else {
          throw createError(
            "vercel-kv",
            `missing required \`url\` option or '${envName}' env.`
          );
        }
      }
      let token = opts.token;
      if (!token) {
        const envName = envPrefix + "REST_API_TOKEN";
        if (envPrefix && process.env[envName]) {
          token = process.env[envName];
        } else {
          throw createError(
            "vercel-kv",
            `missing required \`token\` option or '${envName}' env.`
          );
        }
      }
      _client = new Redis({ ...opts, url, token });
    }
    return _client;
  };

  const scan = async (pattern: string): Promise<string[]> => {
    const client = getClient();
    const keys: string[] = [];
    let cursor = "0";
    do {
      const [nextCursor, scanKeys] = await client.scan(cursor, {
        match: pattern,
        count: opts.scanCount,
      });
      cursor = nextCursor;
      keys.push(...scanKeys);
    } while (cursor !== "0");
    return keys;
  };

  return {
    name: DRIVER_NAME,
    getInstance: getClient,
    hasItem(key) {
      return getClient().exists(r(key)).then(Boolean);
    },
    getItem(key) {
      return getClient().get(r(key));
    },
    setItem(key, value, tOptions) {
      const ttl = tOptions?.ttl ?? opts.ttl;
      return getClient()
        .set(r(key), value, ttl ? { ex: ttl } : undefined)
        .then(() => {});
    },
    removeItem(key) {
      return getClient()
        .unlink(r(key))
        .then(() => {});
    },
    getKeys(base) {
      return scan(m(base));
    },
    async clear(base) {
      const keys = await scan(m(base));
      if (keys.length === 0) {
        return;
      }
      return getClient()
        .del(...keys)
        .then(() => {});
    },
  };
});
