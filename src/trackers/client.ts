import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import { privateAddress, publicHttpsUrl } from "../net.js";
import { retryAfterMs } from "../pace.js";
import { cacheKey } from "../cache.js";
import { load, save } from "../translation/store.js";
import { TrackerError, type Account, type Provider } from "./model.js";

export type Session = {
  cookies: Record<string, Record<string, string>>;
  expires?: number;
  jwt?: string;
  renewAt?: number;
  checked?: number;
  error?: string;
  failures: number;
  until: number;
  calls: number[];
};
export const sessionFor = (scope: string): Session => load<Session>(scope, "session") ?? { cookies: {}, failures: 0, until: 0, calls: [] };

export type Options = {
  forum?: boolean;
  form?: Record<string, string>;
  json?: object;
  login?: boolean;
  file?: boolean;
  host?: string;
  bearer?: string;
  optional?: boolean;
  redirectToFileHost?: boolean;
  referer?: string;
  // Follow at most one explicitly allowlisted path on the same origin or the designated file host.
  redirectPath?: RegExp;
};

// Recheck DNS on each connection. Pin the verified address without changing SNI,
// host or certificate validation. Redirects require a provider-specific path allowlist.
export async function exchange(url: URL, headers: Record<string, string>, body: string | undefined, signal: AbortSignal, max: number) {
  signal.throwIfAborted();
  const addresses = await Promise.race([
    lookup(url.hostname, { all: true }),
    new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new TrackerError("network")), { once: true }))
  ]);
  if (!addresses.length || addresses.some((a) => privateAddress(a.address))) throw new TrackerError("network");
  signal.throwIfAborted();
  const address = addresses[0];
  return new Promise<{ status: number; cookies: string[]; retry?: string; location?: string; data: Buffer }>((resolve, reject) => {
    const req = request(
      url,
      {
        method: body === undefined ? "GET" : "POST",
        headers,
        signal,
        agent: false,
        family: address.family,
        lookup: (_host, _options, cb) => cb(null, address.address, address.family)
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("error", reject);
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > max) res.destroy(new TrackerError("format"));
          else chunks.push(chunk);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            cookies: res.headers["set-cookie"] ?? [],
            retry: res.headers["retry-after"],
            location: res.headers.location,
            data: Buffer.concat(chunks)
          })
        );
      }
    );
    req.on("error", reject);
    req.end(body);
  });
}

const windows = new Map<string, number[]>();
export class Client {
  readonly session: Session;
  constructor(
    readonly account: Account,
    readonly provider: Provider,
    readonly signal: AbortSignal,
    private readonly transport = exchange
  ) {
    this.session = sessionFor(account.scope);
  }
  jar(forum = false) {
    const key = forum ? "forum" : "main";
    return (this.session.cookies[key] ??= {});
  }
  private async reserve() {
    const { session: s, account: a } = this;
    const key = cacheKey([
      a.origin,
      a.id === "assrt" ? "shared" : (a.credentials.username ?? a.credentials.token ?? a.credentials.key ?? a.credentials.manifest)
    ]);
    const now = Date.now();
    if (s.until > now) throw new TrackerError("limited");
    const calls = (windows.get(key) ?? s.calls).filter((t) => t > now - 60000);
    if (calls.length >= (a.id === "assrt" ? 20 : 24)) {
      s.until = calls[0] + 60000;
      throw new TrackerError("limited");
    }
    const next = Math.max(now, (calls.at(-1) ?? 0) + (a.id === "hdbits" ? 1100 : a.id === "assrt" ? 3000 : 500));
    calls.push(next);
    windows.set(key, calls);
    if (windows.size > 2000) windows.delete(windows.keys().next().value!);
    s.calls = calls;
    if (next > now) await sleep(next - now, undefined, { signal: this.signal });
  }
  async get(path: string, opt: Options = {}): Promise<Buffer> {
    if (opt.host && (!opt.file || !this.provider.fileHost?.(opt.host))) throw new TrackerError("format");
    const origin =
      opt.host ?? (opt.forum ? this.provider.forum : opt.file && this.provider.fileOrigin ? this.provider.fileOrigin : this.account.origin);
    if (!origin || !publicHttpsUrl(origin) || !/^\/(?![\/\\])/.test(path) || /[\r\n#\\]/.test(path)) throw new TrackerError("format");
    const url = new URL(path, origin);
    if (url.origin !== origin || url.username || url.password) throw new TrackerError("format");
    const { credentials: c } = this.account;
    const jar = this.jar(opt.forum);
    const headers: Record<string, string> = { "User-Agent": "BttrSubs/1.6 (subtitle client)", "Accept-Encoding": "identity" };
    if (opt.referer) {
      const ref = new URL(opt.referer, origin);
      if (ref.origin !== origin || ref.username || ref.password) throw new TrackerError("format");
      headers.Referer = ref.href;
    }
    if (origin === this.account.origin) {
      if (c.token || opt.bearer) headers.Authorization = "Bearer " + (opt.bearer ?? c.token);
      Object.assign(headers, this.provider.headers?.(c, !!opt.file));
    }
    const cookie = Object.entries(jar)
      .map(([k, v]) => k + "=" + v)
      .join("; ");
    if (cookie && (origin === this.account.origin || opt.forum)) headers.Cookie = cookie;
    const body = opt.form ? new URLSearchParams(opt.form).toString() : opt.json ? JSON.stringify(opt.json) : undefined;
    if (body) headers["Content-Type"] = opt.form ? "application/x-www-form-urlencoded" : "application/json";
    for (let attempt = 0; ; attempt++) {
      await this.reserve();
      const result = await this.transport(url, headers, body, this.signal, opt.file ? 8 * 1024 * 1024 : 3 * 1024 * 1024).catch((err) => {
        if (err instanceof TrackerError) throw err;
        return undefined;
      });
      if (!result || result.status >= 500) {
        if (attempt >= 2 || opt.login || opt.form || opt.file || result?.retry) {
          if (result?.retry) this.session.until = Date.now() + (retryAfterMs(result.retry) ?? 60000);
          throw new TrackerError("network");
        }
        await sleep(500 * 2 ** attempt, undefined, { signal: this.signal });
        continue;
      }
      const { status, data } = result;
      if (status === 429) {
        this.session.until = Date.now() + Math.max(1000, retryAfterMs(result.retry ?? null) ?? 60000);
        throw new TrackerError("limited");
      }
      if (status >= 200 && status < 400 && (this.provider.forum || this.provider.sessionCookies)) {
        for (const line of result.cookies) {
          const pair = line.match(/^([\w.-]+)=([^;\r\n]*)/);
          if (!pair || pair[1] === "__proto__") continue;
          if (!pair[2] || /;\s*max-age=0\b/i.test(line)) delete jar[pair[1]];
          else jar[pair[1]] = pair[2];
        }
      }
      if (opt.redirectPath && [301, 302, 303, 307, 308].includes(status) && result.location) {
        const target = new URL(result.location, url);
        if (
          target.origin !== (opt.redirectToFileHost ? this.provider.fileOrigin : origin) ||
          target.username ||
          target.password ||
          target.hash ||
          /%(?:2f|5c|00)/i.test(target.pathname) ||
          !opt.redirectPath.test(target.pathname + target.search)
        )
          throw new TrackerError("blocked");
        return this.get(target.pathname + target.search, {
          file: opt.redirectToFileHost || opt.file,
          referer: opt.redirectToFileHost ? undefined : path
        });
      }
      if (status === 404 && opt.optional) {
        if (this.provider.id === "subtis" && !/subtitle|not found/i.test(data.toString("utf8", 0, 200))) throw new TrackerError("format");
        return Buffer.alloc(0);
      }
      if (status === 400 && this.provider.id === "assrt") {
        const code = data.toString("utf8", 0, 1024).match(/"status"\s*:\s*(\d+)/)?.[1];
        if (code === "20001") throw new TrackerError("auth");
        if (code === "30900") throw new TrackerError("limited");
      }
      if (
        status === 403 &&
        (this.provider.sessionCookies || this.provider.id === "legendasnet" || !Object.keys(this.provider.fields).length)
      )
        throw new TrackerError("blocked");
      if (status === 401 || status === 403 || (status >= 300 && status < 400 && !opt.login)) throw new TrackerError("auth");
      if (status >= 400) throw new TrackerError(status === 404 ? "permission" : "network");
      if (
        /<title>(?:Just a moment|Attention Required!|Making sure you.re not a bot)|class=["'](?:cf-turnstile|g-recaptcha)["']/i.test(
          data.toString("utf8", 0, 2048)
        )
      )
        throw new TrackerError("blocked");
      if (
        !opt.login &&
        Object.keys(this.provider.fields).length > 0 &&
        /<input[^>]+(?:type=["']?password|name=["']ips_password)/i.test(data.toString("utf8", 0, 65536))
      )
        throw new TrackerError("auth");
      return data;
    }
  }
  async json(path: string, json?: object) {
    const data = await this.get(path, { json });
    try {
      return JSON.parse(data.toString("utf8"));
    } catch {
      throw new TrackerError("format");
    }
  }
  persist() {
    save(this.account.scope, "session", this.session);
  }
}
