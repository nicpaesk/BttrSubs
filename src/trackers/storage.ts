import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheKey, cachePath } from "../cache.js";
import { load, save } from "../translation/store.js";
import type { Account } from "./model.js";

type Entry = { expires: number; value: unknown };
// Include a byte budget because some sources return an archive or a series directory in one response.
const memory = new Map<string, Entry & { bytes: number }>();
const budget = 64 * 1024 * 1024;
let bytesUsed = 0;
function forget(key: string) {
  bytesUsed -= memory.get(key)?.bytes ?? 0;
  memory.delete(key);
}
const scratch = new Map<string, string>();
const ephemeral = new Set<string>();
export const privateRef = (ref: string) => /^tr[a-f0-9]{56}$/.test(ref);
export const scopeOf = (ref: string) => ref.slice(2, 26);
export const vault = (scope: string) => "tracker-data-" + scope;
const parent = (scope: string) => cachePath("trackers", cacheKey(scope));
export function workingDir(scope: string) {
  if (ephemeral.has(scope)) {
    if (!scratch.has(scope)) scratch.set(scope, mkdtempSync(join(tmpdir(), "bttr-tracker-")));
    return scratch.get(scope)!;
  }
  const root = parent(scope);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return root;
}
export function syncDir(key: string) {
  return /^tr[a-f0-9]{24}_/.test(key) ? workingDir(scopeOf(key)) : cachePath("synced");
}
export function cacheGet<T>(a: Account, key: string): T | undefined {
  if (!a.retain) ephemeral.add(a.scope);
  const item = a.retain ? load<Entry>(vault(a.scope), key) : memory.get(a.scope + key);
  if (item && item.expires > Date.now()) return item.value as T;
}
export function cachePut(a: Account, key: string, value: unknown, ttl: number) {
  const item = { value, expires: Date.now() + ttl };
  if (a.retain) save(vault(a.scope), key, item);
  else {
    ephemeral.add(a.scope);
    const bytes = Buffer.byteLength(JSON.stringify(item));
    if (bytes > budget) return;
    forget(a.scope + key);
    while (memory.size >= 5000 || bytesUsed + bytes > budget) forget(memory.keys().next().value!);
    memory.set(a.scope + key, { ...item, bytes });
    bytesUsed += bytes;
  }
}

export function clearScope(owner: string, scope: string) {
  for (const key of memory.keys()) if (key.startsWith(scope)) forget(key);
  ephemeral.delete(scope);
  for (const dir of [
    scratch.get(scope),
    parent(scope),
    cachePath("private", cacheKey(scope)),
    cachePath("trackerData", cacheKey(vault(scope))),
    cachePath("translations", owner, scope)
  ]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
  scratch.delete(scope);
}

setInterval(() => {
  for (const [k, v] of memory) if (v.expires <= Date.now()) forget(k);
  for (const [scope, dir] of scratch) {
    if (![...memory.keys()].some((k) => k.startsWith(scope))) {
      rmSync(dir, { recursive: true, force: true });
      scratch.delete(scope);
    }
  }
}, 60000).unref();
process.on("exit", () => {
  for (const dir of scratch.values()) rmSync(dir, { recursive: true, force: true });
});
