import { existsSync } from "node:fs";
import { join } from "node:path";
import { cacheKey, writeFileWhole } from "../cache.js";
import type { StremioSubtitleRequest, SubSourceSubtitle } from "../types.js";
import { load, save } from "../translation/store.js";
import { Client, sessionFor } from "./client.js";
import { access, activeAccounts, enabledAccounts, cacheGet, cachePut, privateRef, providers, scopeOf, workingDir } from "./accounts.js";
import { identify, records } from "./search.js";
import { attachmentFile } from "./files.js";
import { TrackerError, type Account, type Provider } from "./model.js";

const counters = { searches: 0, failed: 0, duration: 0, files: 0, hits: 0, misses: 0, syncs: 0, synced: 0 };
export const statistics = (scope: string) => load<typeof counters>(scope, "stats") ?? { ...counters };
function count(scope: string, delta: Partial<typeof counters>) {
  const values = statistics(scope);
  for (const key of Object.keys(delta) as (keyof typeof counters)[]) values[key] += delta[key]!;
  save(scope, "stats", values);
}
export function noteSync(ref: string, ok: boolean) {
  if (privateRef(ref)) count(scopeOf(ref), { syncs: 1, synced: Number(ok) });
}

const pending = new Map<string, Promise<unknown>>();
const queues = new Map<string, Promise<void>>();
const controllers = new Map<string, AbortController>();
export function cancel(scope: string) {
  controllers.get(scope)?.abort();
}

function once<T>(a: Account, key: string, work: () => Promise<T>): Promise<T> {
  const id = a.scope + key;
  const prior = pending.get(id);
  if (prior) return prior as Promise<T>;
  if (pending.size >= 32 || [...pending.keys()].filter((k) => k.startsWith(a.scope)).length >= 5)
    return Promise.reject(new TrackerError("busy"));
  const task = Promise.resolve()
    .then(work)
    .finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}

// Serialize cookie updates within a single account. Different providers and links
// never wait for the same queue or share an authentication object.
async function run<T>(owner: string, a: Account, kind: "test" | "file" | "search", work: (c: Client, p: Provider) => Promise<T>) {
  const previous = queues.get(a.scope);
  let unlock!: () => void;
  const hold = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  queues.set(a.scope, hold);
  const started = Date.now();
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(kind === "file" ? 12000 : 18000)]);
  const active = () => (kind === "test" ? enabledAccounts : activeAccounts)(owner).some((next) => next.scope === a.scope);
  try {
    await previous;
    if (!active() || signal.aborted) throw new TrackerError("missing");
    controllers.set(a.scope, controller);
    const p = providers.find((p) => p.id === a.id)!;
    const c = new Client(a, p, signal);
    const s = c.session;
    if (s.until > Date.now()) throw new TrackerError("limited");
    try {
      if (kind === "test" || ((s.expires ?? 0) <= Date.now() && ((p.forum && !c.jar(true).pass_hash) || !p.origin))) await p.connect(c);
      const result = await work(c, p);
      signal.throwIfAborted();
      if (!active()) throw new TrackerError("missing");
      if (kind === "test" || (s.expires ?? 0) <= Date.now()) {
        s.checked = Date.now();
        s.expires = s.checked + 10 * 60000;
      }
      if (p.requiresTest && kind === "test") s.testPassed = true;
      s.failures = 0;
      s.error = undefined;
      return result;
    } catch (err) {
      const problem = err instanceof TrackerError ? err : new TrackerError("network");
      s.error = problem.message;
      if (p.requiresTest && (kind === "test" || ["blocked", "auth", "permission", "format"].includes(problem.kind))) {
        s.testPassed = false;
      }
      if (problem.kind === "auth" || problem.kind === "blocked" || problem.kind === "permission") {
        s.cookies = {};
        s.checked = undefined;
        s.expires = 0;
        s.until = Date.now() + 60000;
      }
      if (problem.kind !== "identity" && ++s.failures >= 3)
        s.until = Math.max(s.until, Date.now() + Math.min(900000, 30000 * 2 ** (s.failures - 3)));
      if (kind === "search" && active()) count(a.scope, { failed: 1 });
      throw problem;
    } finally {
      if (active()) {
        c.persist();
        if (kind === "search") count(a.scope, { searches: 1, duration: Date.now() - started });
      }
    }
  } finally {
    controllers.delete(a.scope);
    if (queues.get(a.scope) === hold) queues.delete(a.scope);
    unlock();
  }
}

export function testTracker(owner: string, a: Account) {
  return once(a, "test", () => run(owner, a, "test", async () => undefined));
}

export function searchTracker(owner: string, a: Account, r: StremioSubtitleRequest, wanted: string[], tmdb?: string) {
  const key = cacheKey([r.type, r.imdbId, r.season, r.episode, r.filename, r.videoSize, wanted]);
  return once(a, key, async () => {
    if (!activeAccounts(owner).some((b) => b.scope === a.scope)) return [];
    const cached = cacheGet<SubSourceSubtitle[]>(a, key);
    const auth = sessionFor(a.scope);
    if (cached && (auth.expires ?? 0) > Date.now() && cached.every((s) => cacheGet(a, s.ref!))) {
      count(a.scope, { hits: 1 });
      return cached;
    }
    count(a.scope, { misses: 1 });
    return run(owner, a, "search", async (c, p) => {
      const q =
        ["hdbits", "yify"].includes(p.id) && r.type === "movie"
          ? { ...r, imdbId: r.imdbId!, wanted, titles: [] }
          : await identify(r, wanted, tmdb);
      c.signal.throwIfAborted();
      if (p.id === "hdbits" && r.type === "series" && !q.tvdb) throw new TrackerError("identity");
      if (p.forum && !q.titles.length) throw new TrackerError("identity");
      const files = await p.search(c, q);
      c.signal.throwIfAborted();
      const results = records(p, a, q, files);
      cachePut(a, key, results, results.length ? 300000 : 90000);
      return results;
    });
  });
}

export function trackerLookups(owner: string, r: StremioSubtitleRequest, wanted: string[], tmdb: string | undefined, late: () => void) {
  if (
    !/^tt\d{5,12}$/.test(r.imdbId ?? "") ||
    !["movie", "series"].includes(r.type) ||
    (r.type === "series" && (r.season === undefined || !r.episode))
  )
    return [];
  return activeAccounts(owner)
    .filter(
      (a) =>
        providers.find((p) => p.id === a.id)?.accepts?.(r.type, wanted) !== false &&
        (a.id !== "yify" || r.type === "movie")
    )
    .map(
      (a) =>
        new Promise<SubSourceSubtitle[]>((resolve) => {
          const timer = setTimeout(() => {
            late();
            resolve([]);
          }, 750).unref();
          searchTracker(owner, a, r, wanted, tmdb)
            .then(resolve, () => resolve([]))
            .finally(() => clearTimeout(timer));
        })
    );
}

export async function trackerFile(owner: string, ref: string) {
  const { a, ticket } = access(owner, ref);
  return once(a, ref, async () => {
    const dir = workingDir(a.scope);
    const ext = cacheGet<string>(a, "file-" + ref);
    if (ext && existsSync(join(dir, ref + ext))) {
      count(a.scope, { hits: 1 });
      return { file: join(dir, ref + ext), filename: "subtitle" + ext };
    }
    count(a.scope, { misses: 1 });
    return run(owner, a, "file", async (c, p) => {
      const result = await attachmentFile(await p.download(c, ticket.path), ticket, c.signal);
      c.signal.throwIfAborted();
      access(owner, ref);
      const file = join(dir, ref + result.ext);
      await writeFileWhole(file, result.text);
      access(owner, ref);
      cachePut(a, "file-" + ref, result.ext, a.retain ? 86400000 : 1800000);
      count(a.scope, { files: 1 });
      return { file, filename: "subtitle" + result.ext };
    });
  });
}
