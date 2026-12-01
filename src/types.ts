export type StorageValue = null | string | number | boolean | object;
export type WatchEvent = "update" | "remove";
export type WatchCallback = (event: WatchEvent, key: string) => any;

type MaybePromise<T> = T | Promise<T>;

type MaybeDefined<T> = T extends any ? T : any;

/** Types that {@link Storage.getItem} can convert the stored value to. */
export type GetItemType = keyof GetItemTypeMap;

export interface GetItemTypeMap {
  text: string;
  json: JSONValue;
  bytes: Uint8Array;
  stream: ReadableStream<Uint8Array>;
  blob: Blob;
}

export type JSONValue = string | number | boolean | null | JSONObject | JSONArray;
export interface JSONObject {
  [key: string]: JSONValue;
}
export type JSONArray = JSONValue[];

export type Unwatch = () => MaybePromise<void>;

export interface StorageMeta {
  atime?: Date;
  mtime?: Date;
  ttl?: number;
  [key: string]: StorageValue | Date | undefined;
}

// TODO: type ttl
export type TransactionOptions = Record<string, any>;

/** Options accepted when reading items, adding the `type` conversion option. */
export type GetItemOptions<K extends GetItemType = GetItemType> = TransactionOptions & {
  /** Convert the stored value to this type. Defaults to lenient JSON parsing. */
  type?: K;
};

/** {@link GetItemOptions} with a `type` that is required, selecting the return type. */
type TypedGetItemOptions<K extends GetItemType> = TransactionOptions & { type: K };

/** {@link GetItemOptions} with no `type`, keeping the default return type. */
type UntypedGetItemOptions = TransactionOptions & { type?: undefined };

/** An entry accepted by {@link Storage.getItems}: a key, or a key with per item options. */
export type GetItemsInput = string | { key: string; options?: GetItemOptions };

/**
 * Value type of a {@link GetItemsInput}, based on its per item `type`.
 *
 * Falls back to `Default` (the `type` of the common options, or the storage's value type)
 * for entries that do not set one.
 */
type GetItemsItemKey<Item> = Item extends string
  ? Item
  : Item extends { key: infer K extends string }
    ? K
    : string;

type GetItemsFallback<Item, Fallback, StorageT> = [StorageT] extends [StorageDefinition]
  ? StorageItemType<StorageT, GetItemsItemKey<Item>> | Fallback
  : Fallback;

type GetItemsOptionValue<Opt, Item, Default, StorageT> = Opt extends undefined
  ? GetItemsFallback<Item, Default, StorageT>
  : Opt extends { type: infer K extends GetItemType }
    ? GetItemTypeMap[K] | null
    : Opt extends { type?: (infer K) | undefined }
      ? Exclude<K, undefined> extends GetItemType
        ? [Exclude<K, undefined>] extends [never]
          ? GetItemsFallback<Item, Default, StorageT>
          : GetItemTypeMap[Exclude<K, undefined>] | GetItemsFallback<Item, Default, StorageT> | null
        : GetItemsFallback<Item, Default, StorageT>
      : GetItemsFallback<Item, Default, StorageT>;

type GetItemsValue<Item, Default, StorageT = never> = Item extends any
  ? "options" extends keyof Item
    ? [Item["options"]] extends [never]
      ? GetItemsFallback<Item, Default, StorageT>
      : GetItemsOptionValue<Item["options"], Item, Default, StorageT>
    : GetItemsFallback<Item, Default, StorageT>
  : never;

export type GetKeysOptions = TransactionOptions & {
  maxDepth?: number;
};

export interface DriverFlags {
  maxDepth?: boolean;
  ttl?: boolean;
}

export interface DriverDependency {
  /**
   * Name of the npm package to install.
   *
   * Can differ from the import specifier used by the driver (e.g. `uploadthing` for `uploadthing/server`).
   */
  name: string;

  /**
   * Import specifier the driver uses, when it differs from `name` (e.g. `uploadthing/server`).
   *
   * Defaults to `name` when not set.
   */
  import?: string;

  /**
   * Supported version range of the package.
   */
  version: string;

  /**
   * The dependency is only needed for some driver features or configurations.
   */
  optional?: boolean;
}

/**
 * Third-party packages a driver dynamically imports, keyed by the driver option
 * that can be used to provide them (usually `lib`).
 *
 * Drivers expose this as a `DRIVER_DEPENDENCIES` export so that consumer frameworks
 * can check or install what a configured driver needs.
 */
export type DriverDependencies = Record<string, DriverDependency>;

export interface Driver<OptionsT = any, InstanceT = any> {
  name?: string;
  flags?: DriverFlags;
  options?: OptionsT;
  getInstance?: () => InstanceT;
  hasItem: (key: string, opts: TransactionOptions) => MaybePromise<boolean>;
  getItem: (key: string, opts?: TransactionOptions) => MaybePromise<StorageValue>;
  /** @experimental */
  getItems?: (
    items: { key: string; options?: TransactionOptions }[],
    commonOptions?: TransactionOptions,
  ) => MaybePromise<{ key: string; value: StorageValue }[]>;
  /** @experimental */
  getItemRaw?: (key: string, opts: TransactionOptions) => MaybePromise<unknown>;
  setItem?: (key: string, value: string, opts: TransactionOptions) => MaybePromise<void>;
  /** @experimental */
  setItems?: (
    items: { key: string; value: string; options?: TransactionOptions }[],
    commonOptions?: TransactionOptions,
  ) => MaybePromise<void>;
  /** @experimental */
  setItemRaw?: (key: string, value: any, opts: TransactionOptions) => MaybePromise<void>;
  removeItem?: (key: string, opts: TransactionOptions) => MaybePromise<void>;
  getMeta?: (key: string, opts: TransactionOptions) => MaybePromise<StorageMeta | null>;
  getKeys: (base: string, opts: GetKeysOptions) => MaybePromise<string[]>;
  clear?: (base: string, opts: TransactionOptions) => MaybePromise<void>;
  dispose?: () => MaybePromise<void>;
  watch?: (callback: WatchCallback) => MaybePromise<Unwatch>;
}

type StorageDefinition = {
  items: unknown;
  [key: string]: unknown;
};

type StorageItemMap<T> = T extends StorageDefinition ? T["items"] : T;
type StorageItemType<T, K> = K extends keyof StorageItemMap<T>
  ? StorageItemMap<T>[K]
  : T extends StorageDefinition
    ? StorageValue
    : T;

export interface Storage<T extends StorageValue = StorageValue> {
  // Item
  hasItem<U extends Extract<T, StorageDefinition>, K extends keyof StorageItemMap<U>>(
    key: K,
    opts?: TransactionOptions,
  ): Promise<boolean>;
  hasItem(key: string, opts?: TransactionOptions): Promise<boolean>;

  getItem<U extends Extract<T, StorageDefinition>, K extends string & keyof StorageItemMap<U>>(
    key: K,
    opts?: UntypedGetItemOptions,
  ): Promise<StorageItemType<T, K> | null>;

  getItem<K extends GetItemType>(
    key: string,
    opts: TypedGetItemOptions<K>,
  ): Promise<GetItemTypeMap[K] | null>;

  getItem<R = StorageItemType<T, string>>(
    key: string,
    opts?: UntypedGetItemOptions,
  ): Promise<R | null>;

  getItem<
    U extends Extract<T, StorageDefinition>,
    KKey extends string & keyof StorageItemMap<U>,
    KType extends GetItemType = GetItemType,
  >(
    key: KKey,
    opts?: GetItemOptions<KType>,
  ): Promise<StorageItemType<T, KKey> | GetItemTypeMap[KType] | null>;

  getItem<K extends GetItemType = GetItemType, R = StorageItemType<T, string>>(
    key: string,
    opts?: GetItemOptions<K>,
  ): Promise<R | GetItemTypeMap[K] | null>;

  /** @experimental */
  getItems<K extends GetItemType, const Items extends readonly GetItemsInput[] = GetItemsInput[]>(
    items: Items,
    commonOptions: TypedGetItemOptions<K>,
  ): Promise<{ key: string; value: GetItemsValue<Items[number], GetItemTypeMap[K] | null> }[]>;

  /** @experimental */
  getItems<
    U extends T = T,
    const Items extends readonly (string | { key: string; options?: UntypedGetItemOptions })[] = (
      | string
      | { key: string; options?: UntypedGetItemOptions }
    )[],
  >(
    items: Items,
    commonOptions?: UntypedGetItemOptions,
  ): Promise<
    {
      key: string;
      value: GetItemsFallback<Items[number], [U] extends [StorageDefinition] ? null : U, U>;
    }[]
  >;

  /** @experimental */
  getItems<U extends T = T, const Items extends readonly GetItemsInput[] = GetItemsInput[]>(
    items: Items,
    commonOptions?: UntypedGetItemOptions,
  ): Promise<
    {
      key: string;
      value: GetItemsValue<Items[number], [U] extends [StorageDefinition] ? null : U, U>;
    }[]
  >;

  /** @experimental */
  getItems<
    K extends GetItemType = GetItemType,
    U extends T = T,
    const Items extends readonly (string | { key: string; options?: UntypedGetItemOptions })[] = (
      | string
      | { key: string; options?: UntypedGetItemOptions }
    )[],
  >(
    items: Items,
    commonOptions?: GetItemOptions<K>,
  ): Promise<
    {
      key: string;
      value: GetItemsFallback<
        Items[number],
        [U] extends [StorageDefinition] ? GetItemTypeMap[K] | null : U | GetItemTypeMap[K] | null,
        U
      >;
    }[]
  >;

  /** @experimental */
  getItems<
    K extends GetItemType = GetItemType,
    U extends T = T,
    const Items extends readonly GetItemsInput[] = GetItemsInput[],
  >(
    items: Items,
    commonOptions?: GetItemOptions<K>,
  ): Promise<
    {
      key: string;
      value: GetItemsValue<
        Items[number],
        [U] extends [StorageDefinition] ? GetItemTypeMap[K] | null : U | GetItemTypeMap[K] | null,
        U
      >;
    }[]
  >;
  /** @experimental See https://github.com/unjs/unstorage/issues/142 */
  getItemRaw: <T = any>(key: string, opts?: TransactionOptions) => Promise<MaybeDefined<T> | null>;

  setItem<U extends Extract<T, StorageDefinition>, K extends keyof StorageItemMap<U>>(
    key: K,
    value: StorageItemType<T, K>,
    opts?: TransactionOptions,
  ): Promise<void>;
  setItem<U extends T>(key: string, value: U, opts?: TransactionOptions): Promise<void>;

  /** @experimental */
  setItems: <U extends T>(
    items: { key: string; value: U; options?: TransactionOptions }[],
    commonOptions?: TransactionOptions,
  ) => Promise<void>;
  /** @experimental See https://github.com/unjs/unstorage/issues/142 */
  setItemRaw: <T = any>(
    key: string,
    value: MaybeDefined<T>,
    opts?: TransactionOptions,
  ) => Promise<void>;

  removeItem<U extends Extract<T, StorageDefinition>, K extends keyof StorageItemMap<U>>(
    key: K,
    opts?: (TransactionOptions & { removeMeta?: boolean }) | boolean /* legacy: removeMeta */,
  ): Promise<void>;
  removeItem(
    key: string,
    opts?: (TransactionOptions & { removeMeta?: boolean }) | boolean /* legacy: removeMeta */,
  ): Promise<void>;

  // Meta
  getMeta: (
    key: string,
    opts?: (TransactionOptions & { nativeOnly?: boolean }) | boolean /* legacy: nativeOnly */,
  ) => MaybePromise<StorageMeta>;
  setMeta: (key: string, value: StorageMeta, opts?: TransactionOptions) => Promise<void>;
  removeMeta: (key: string, opts?: TransactionOptions) => Promise<void>;
  // Keys
  getKeys: (base?: string, opts?: GetKeysOptions) => Promise<string[]>;
  // Utils
  clear: (base?: string, opts?: TransactionOptions) => Promise<void>;
  dispose: () => Promise<void>;
  watch: (callback: WatchCallback) => Promise<Unwatch>;
  unwatch: () => Promise<void>;
  // Mount
  mount: (base: string, driver: Driver) => Storage;
  unmount: (base: string, dispose?: boolean) => Promise<void>;
  getMount: (key?: string) => { base: string; driver: Driver };
  getMounts: (base?: string, options?: { parents?: boolean }) => { base: string; driver: Driver }[];
  // Aliases
  keys: Storage["getKeys"];
  get: Storage<T>["getItem"];
  set: Storage<T>["setItem"];
  has: Storage<T>["hasItem"];
  del: Storage<T>["removeItem"];
  remove: Storage<T>["removeItem"];
}
