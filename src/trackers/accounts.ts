import { yify } from "./yify.js";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheKey, cachePath } from "../cache.js";
import { publicHttpsUrl } from "../net.js";
import { load, save, Problem } from "../translation/store.js";
import { hdbits } from "./hdbits.js";
import { karagarga } from "./karagarga.js";
import { avistaz } from "./avistaz.js";
import { cinemaz } from "./cinemaz.js";
import { unit3d } from "./unit3d.js";
import { releasePages, TrackerError, type Account, type Provider } from "./model.js";
import { sessionFor } from "./client.js";

export const providers = [karagarga, hdbits, avistaz, cinemaz, unit3d, yify];
export function approvedSites() {
  return (process.env.TRACKER_UNIT3D_ORIGINS ?? "")
    .split(",")
    .map((x) => x.trim().replace(/\/$/, ""))
    .filter((x) => !!x && publicHttpsUrl(x)?.origin === x && !new URL(x).port);
}
export const accounts = (owner: string) => load<Account[]>(owner, "tracker-accounts") ?? [];
export function activeAccounts(owner: string) {
  return accounts(owner).filter(
    (a) => a.enabled && providers.some((p) => p.id === a.id && (p.origin ? a.origin === p.origin : approvedSites().includes(a.origin)))
  );
}

export function parseAccount(p: Provider, v: Record<string, unknown>, old?: Account): Account {
  if (!v || typeof v !== "object") throw new Problem("Invalid configuration");
  const origin = p.origin || String(v.origin ?? "");
  if (!p.origin && !approvedSites().includes(origin)) throw new Problem("Site must be approved in TRACKER_UNIT3D_ORIGINS.");
  const credentials: Record<string, string> = {};
  for (const [k, label] of Object.entries(p.fields)) {
    const field = v[k];
    if (field && typeof field !== "string") throw new Problem("Invalid credential");
    const value = typeof field === "string" && field ? field : old?.origin === origin ? (old.credentials[k] ?? "") : "";
    if (!value && !label.includes("optional")) throw new Problem("Missing " + label);
    if (/[\x00-\x1f\x7f]/.test(value) || value.length > 8192) throw new Problem("Invalid credential");
    if (k === "cookie" && !value.split(";").every((x) => /^\s*[\w.-]+=[\x21-\x7e]*\s*$/.test(x)))
      throw new Problem("Use name=value cookie pairs separated by a semicolon.");
    credentials[k] = value;
  }
  const enabled = v.enabled === true;
  const priority = Number(v.priority ?? 0);
  if (!Number.isInteger(priority) || Math.abs(priority) > 10) throw new Problem("Priority must be between −10 and 10.");
  if (enabled && v.permission !== true) throw new Problem("Confirm authorization for subtitle access and automation.");
  const pages = !p.pages ? "" : v.pages ? String(v.pages) : (old?.pages ?? "");
  if (p.pages) {
    try {
      if (!releasePages(pages, origin).length) throw new Error();
    } catch {
      throw new Problem("Enter IMDb IDs and matching HTTPS release pages, one per line. No query strings.");
    }
  }
  const retain = v.retain === true;
  if (v.ai && !retain) throw new Problem("AI needs permission for private caching and derivative translations.");
  return { id: p.id, scope: randomBytes(12).toString("hex"), enabled, priority, credentials, origin, pages, retain, ai: v.ai === true };
}

type Entry = { expires: number; value: unknown };
const memory = new Map<string, Entry>();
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
    if (memory.size >= 5000) memory.delete(memory.keys().next().value!);
    memory.set(a.scope + key, item);
  }
}
export type Ticket = { path: string; language: string; season?: number; episode?: number; absolute?: number; pack?: boolean };
export function access(owner: string, ref: string, ai = false) {
  const a = privateRef(ref) && activeAccounts(owner).find((a) => a.scope === scopeOf(ref));
  if (!a || (ai && !(a.ai && a.retain))) throw new TrackerError("missing");
  const ticket = cacheGet<Ticket>(a, ref);
  if (!ticket) throw new TrackerError("missing");
  const session = sessionFor(a.scope);
  if (!session.checked || !session.expires || session.expires <= Date.now()) throw new TrackerError("auth");
  return { a, ticket };
}
export function permitted(owner: string, ref: string, ai = false) {
  try {
    access(owner, ref, ai);
    return true;
  } catch {
    return false;
  }
}

export function replace(owner: string, id: string, next?: Account) {
  const all = accounts(owner);
  const old = all.find((a) => a.id === id);
  save(owner, "tracker-accounts", [...all.filter((a) => a.id !== id), ...(next ? [next] : [])]);
  if (!old) return;
  const { scope } = old;
  for (const key of memory.keys()) if (key.startsWith(scope)) memory.delete(key);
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
  for (const [k, v] of memory) if (v.expires <= Date.now()) memory.delete(k);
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
