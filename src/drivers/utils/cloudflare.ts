import { createError } from "./index.ts";

/**
 * Structural subset of Cloudflare's `KVNamespace` used by the KV driver.
 *
 * Typing `binding` against the module form of `@cloudflare/workers-types`
 * rejects bindings typed through the global form when the DOM lib is also
 * loaded, because the two copies of web globals (e.g. `ReadableStream`)
 * diverge. A structural type accepts both forms.
 */
export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string }): Promise<{
    keys: { name: string }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface R2ObjectLike {
  key: string;
  size: number;
  etag: string;
  uploaded: Date;
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  body: unknown;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  blob(): Promise<unknown>;
}

/**
 * Structural subset of Cloudflare's `R2Bucket` used by the R2 driver.
 * See {@link KVNamespaceLike} for why this is not `R2Bucket` itself.
 */
export interface R2BucketLike {
  head(key: string): Promise<R2ObjectLike | null>;
  get(key: string, options?: Record<string, unknown>): Promise<R2ObjectBodyLike | null>;
  put(key: string, value: unknown, options?: Record<string, unknown>): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ objects: { key: string }[] }>;
}

type Binding = KVNamespaceLike | R2BucketLike;

let _env: Promise<Record<string, unknown> | undefined> | undefined;

/**
 * Lazily import `env` from the `cloudflare:workers` builtin module.
 *
 * Resolves to `undefined` outside of Cloudflare Workers.
 */
function importEnv(): Promise<Record<string, unknown> | undefined> {
  return (_env ??= import("cloudflare:workers").then(
    (m) => m.env as unknown as Record<string, unknown>,
    () => undefined,
  ));
}

export function getBinding<T extends Binding>(binding: T | string): T | Promise<T> {
  if (typeof binding !== "string") {
    return validateBinding(binding, "[binding]");
  }
  return importEnv().then((env) => validateBinding(env?.[binding] as T, binding));
}

function validateBinding<T extends Binding>(binding: T | undefined, bindingName: string): T {
  if (!binding) {
    throw createError("cloudflare", `Invalid binding \`${bindingName}\`: \`${binding}\``);
  }

  for (const key of ["get", "put", "delete"]) {
    if (!(key in binding)) {
      throw createError(
        "cloudflare",
        `Invalid binding \`${bindingName}\`: \`${key}\` key is missing`,
      );
    }
  }

  return binding;
}

export function getKVBinding(
  binding: KVNamespaceLike | string = "STORAGE",
): KVNamespaceLike | Promise<KVNamespaceLike> {
  return getBinding(binding);
}

export function getR2Binding(
  binding: R2BucketLike | string = "BUCKET",
): R2BucketLike | Promise<R2BucketLike> {
  return getBinding(binding);
}
