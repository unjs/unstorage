/// <reference types="@cloudflare/workers-types" />
import kvBinding from "../../src/drivers/cloudflare-kv-binding.ts";
import r2Binding from "../../src/drivers/cloudflare-r2-binding.ts";

// Bindings as the ambient @cloudflare/workers-types declare them (what `env` holds in a Worker)
declare const KV: KVNamespace;
declare const BUCKET: R2Bucket;

kvBinding({ binding: KV });
r2Binding({ binding: BUCKET });
