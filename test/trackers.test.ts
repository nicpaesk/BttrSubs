import { afterAll, afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { lookup } from "node:dns/promises";
import AdmZip from "adm-zip";
import { config } from "../src/config.js";
import { cacheKey, cachePath } from "../src/cache.js";
import { sealSettings } from "../src/profile.js";
import { createApp } from "../src/app.js";
import { ownerOf, save } from "../src/translation/store.js";
import { defaults } from "../src/translation/settings.js";
import { translate } from "../src/translation/jobs.js";
import { filterAndRankDubtitles } from "../src/matching.js";
import { syncKey, knownSync } from "../src/sync.js";
import { qualityTier } from "../src/quality.js";
import { getCachedSubtitleFile } from "../src/downloads.js";
import { Client, exchange, sessionFor } from "../src/trackers/client.js";
import { accounts, activeAccounts, parseAccount, permitted, replace, syncDir } from "../src/trackers/accounts.js";
import { episodeFits, languageOf, titleFits, TrackerError, type Provider, type Query } from "../src/trackers/model.js";
import { testTracker, searchTracker, trackerFile, trackerLookups, statistics } from "../src/trackers/index.js";
import { identify, records } from "../src/trackers/search.js";
import { distinctTracks } from "../src/trackers/dedup.js";
import { subtitleFile } from "../src/trackers/files.js";
import { karagarga } from "../src/trackers/karagarga.js";
import { planetdp } from "../src/trackers/planetdp.js";
import { hdbits } from "../src/trackers/hdbits.js";
import { unit3d } from "../src/trackers/unit3d.js";
import { yify } from "../src/trackers/yify.js";

const dir = mkdtempSync(join(tmpdir(), "bttr-tr-tests-"));
Object.assign(config, { configSecret: "a long and private synthetic secret for these tests", cacheDir: dir, publicBaseUrl: undefined });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const q: Query = {
  titles: ["Winter", "冬"],
  year: 1962,
  type: "movie",
  imdbId: "tt1234567",
  id: "tt1234567",
  wanted: ["english", "portuguese (br)"]
};
const ep: Query = { ...q, type: "series", season: 2, episode: 3, tvdb: 44 };
const settings = {
  enabled: true,
  username: "viewer",
  passkey: "the-secret-passkey",
  password: "the-secret-password",
  permission: true,
  retain: true
};
const srt = "1\n00:00:01,001 --> 00:00:03,003\nWinter has come.\n";
const entry = { id: 9, filename: "Winter.1962.GROUP.srt", language: "uk" };
const client = (p: Provider, v = {}) => new Client(parseAccount(p, { ...settings, ...v }), p, new AbortController().signal);
const b = Buffer.from(srt);
const get = () => vi.spyOn(Client.prototype, "get");
function mockHDB() {
  return get().mockImplementation(async (path, opt) => {
    if (path === "/api/torrents") return Buffer.from(JSON.stringify({ data: [{ id: 1, name: "Winter.1962" }] }));
    if (path === "/api/subtitles" && opt?.json) return Buffer.from(JSON.stringify({ data: [entry, entry] }));
    if (path === "/getdox.php?id=9&passkey=the-secret-passkey" && opt?.file) return b;
    throw new Error("not a subtitle path");
  });
}

it("validates credentials, prevents accidental retention and restricts UNIT3D origins", () => {
  expect(activeAccounts("new")).toEqual([]);
  expect(() => parseAccount(hdbits, {})).toThrow(/Username/);
  expect(() => parseAccount(hdbits, { ...settings, permission: false })).toThrow(/authorization/);
  expect(() => parseAccount(hdbits, { ...settings, priority: 11 })).toThrow(/Priority/);
  expect(() => parseAccount(hdbits, { ...settings, ai: true, retain: false })).toThrow(/permission/);
  vi.stubEnv("TRACKER_UNIT3D_ORIGINS", "https://localhost,http://untrusted.test,https://approved.test");
  expect(() => client(unit3d, { origin: "https://localhost", token: "abc" })).toThrow();
  expect(() => client(unit3d, { origin: "https://other.test", token: "abc" })).toThrow();
});

it("resolves TMDB aliases with verified IMDb identity, reuses results and distinguishes remakes", async () => {
  const mock = vi.fn(async (url: string) =>
    Response.json(
      url.includes("cinemeta")
        ? { meta: { name: "Winter", year: 1962 } }
        : url.includes("find/")
          ? { movie_results: [{ id: 77 }] }
          : { original_title: "冬", alternative_titles: { titles: [{ title: "Hiver" }] }, external_ids: { imdb_id: q.id } }
    )
  );
  vi.stubGlobal("fetch", mock);
  const a = await identify(q, q.wanted, "fake");
  expect(a.tmdb).toBe(77);
  expect(titleFits("冬.1962", a)).toBe(true);
  expect(titleFits("Hiver (1962) 1080p", a)).toBe(true);
  expect(titleFits("Winter (1990)", a)).toBe(false);
  expect(titleFits("Winter 1962", a, "tt2222222")).toBe(false);
  expect(titleFits("Another Winter 1962", a)).toBe(false);
  await identify(q, q.wanted, "fake");
  expect(mock).toHaveBeenCalledTimes(3);
});

it("handles separate KG logins, approved foreign-title rows and safe attachments only", async () => {
  const c = client(karagarga);
  const call = get().mockImplementation(async (path, options) => {
    if (path === "/takelogin.php") c.jar().pass = "tracker-cookie";
    if (options?.forum && options.login) {
      if (!options.form) return Buffer.from('<input name="auth_key" value="nonce">');
      expect(options.form.auth_key).toBe("nonce");
      Object.assign(c.jar(true), { session_id: "forum-session", pass_hash: "hash" });
    }
    if (path.startsWith("/pots"))
      return Buffer.from(
        '<table cellspacing="5"><tr><td>1</td><td>冬 (1962)</td><td></td><td></td><td></td><td>Brazilian Portuguese</td><td></td><td></td><td></td><td class="approved"><a href="https://forum.karagarga.in/topic/44-winter/">entry</a></td><td></td></tr></table>'
      );
    if (path.startsWith("/topic/"))
      return Buffer.from(
        '<div class="post entry-content"><p>Translated by Ana <span class="desc lighter">19 downloads</span><a href="/download/file.php?id=7"><strong>Winter.srt</strong></a></p><p><span class="desc lighter">90 downloads</span><a href="https://wrong.test/download/file.php?id=1"><strong>Bad</strong></a></p></div>'
      );
    return b;
  });
  await karagarga.connect(c);
  expect(c.jar(true).pass).toBeUndefined();
  const files = await karagarga.search(c, q);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ credit: "Ana", downloads: 19 });
  expect(await karagarga.download(c, files[0].path)).toEqual(b);
  expect(call.mock.calls.at(-1)?.[1]?.forum).toBe(true);
  expect(await karagarga.search(c, ep)).toEqual([]);
  const [s] = records(karagarga, c.account, q, files);
  expect(s.language).toBe("portuguese (br)");
  expect(qualityTier(s)).toBe(2);
  expect(s.contributors?.[0].displayname).toBe("Ana");
});

it("HDBits uses TVDB plus season and rejects another episode or commentary", async () => {
  const c = client(hdbits);
  const mock = vi
    .spyOn(c, "json")
    .mockResolvedValueOnce({
      data: [
        { id: 12, name: "Winter S02E03" },
        { id: 13, name: "Winter S02E04" }
      ]
    })
    .mockResolvedValueOnce({ data: [entry, { ...entry, id: 8, filename: "Winter.S02E04.srt" }, { ...entry, title: "Commentary" }] });
  expect(await hdbits.search(c, ep)).toHaveLength(1);
  expect(mock.mock.calls[0][1]).toMatchObject({ tvdb: { id: 44, season: 2 } });
  expect(mock).toHaveBeenCalledTimes(2);
  expect(await hdbits.search(c, { ...ep, tvdb: undefined })).toEqual([]);
  expect(episodeFits("Winter 2x03", ep, true)).toBe(true);
  expect(episodeFits("Winter 1x03", ep, true)).toBe(false);
});

it("requires UNIT3D v1 permissions and rejects conflicting API identifiers", async () => {
  vi.stubEnv("TRACKER_UNIT3D_ORIGINS", "https://sub.test");
  const c = client(unit3d, { token: "fake", origin: "https://sub.test" });
  const row = {
    ...entry,
    type: "movie",
    tmdb_id: 77,
    language: "fr",
    extension: "srt",
    release_match: { file_name: true, file_size: true }
  };
  const mock = vi
    .spyOn(c, "json")
    .mockResolvedValueOnce({ permissions: {} })
    .mockResolvedValueOnce({ provider: "unit3d", api_version: 1, status: "ok", permissions: { search: true, download: true } })
    .mockResolvedValueOnce({ data: [row, { ...row, imdb_id: "tt7777777" }] });
  await expect(unit3d.connect(c)).rejects.toThrow(/permission/);
  await unit3d.connect(c);
  const files = await unit3d.search(c, { ...q, tmdb: 77, filename: "Winter.mkv", videoSize: "2000" });
  expect(files).toHaveLength(1);
  expect(files[0].exact).toBe(true);
  expect(mock.mock.calls[2][0]).toContain("tmdb_id=77");
  const stub = get().mockResolvedValue(b);
  await unit3d.download(c, files[0].path);
  expect(stub.mock.calls[0][0]).toBe("/api/subtitles/9/download");
});
it("keeps YIFY ratings, SDH and release labels and binds the ZIP to the same attachment", async () => {
  const c = client(yify);
  const mock = get()
    .mockResolvedValueOnce(
      Buffer.from(
        '<table class="other-subs"><tr><td class="rating-cell">8</td><td class="sub-lang">English</td><td><a href="/subtitles/winter-yify-21">Winter</a><span class="hi-subtitle"></span></td></tr></table>'
      )
    )
    .mockResolvedValueOnce(Buffer.from('<a class="download-subtitle" href="/subtitle/winter-21.zip">Get</a>'))
    .mockResolvedValueOnce(b);
  const [row] = await yify.search(c, q);
  expect(row).toMatchObject({ rating: 8, sdh: true, release: "Winter" });
  await yify.download(c, row.path);
  expect(mock.mock.calls.at(-1)?.[0]).toBe("/subtitle/winter-21.zip");
  expect(await yify.search(c, ep)).toEqual([]);
});
it("handles language variants and ranks trusted retail before community and unknown releases", () => {
  expect(languageOf("Brazilian Portuguese")).toBe("portuguese (br)");
  expect(languageOf("zh-Hant")).toBe("chinese (traditional)");
  const c = client(hdbits);
  const movie = { ...q, filename: "Winter.1962.Extended.1080p-GROUP.mkv" };
  const file = { language: "en", path: "/a", filename: "Winter.srt", release: "Netflix.1962.Extended.1080p-GROUP" };
  const rows = records(hdbits, c.account, movie, [
    file,
    { ...file, path: "/b", community: true },
    { ...file, path: "/c", release: "Winter Directors Cut" },
    { ...file, path: "/d", release: "AI translation" }
  ]);
  expect(rows).toHaveLength(3);
  const ranked = filterAndRankDubtitles([...rows, { ...rows[0], source: "itunes", productionType: "Retail" }], movie, {
    requireDub: false
  });
  expect(ranked.map((r) => r.quality)).toEqual([3, 2, 1]);
  expect(ranked[2].releaseMatch).toBeGreaterThan(0);
});

it("bounds ZIP work, checks episode membership and rejects HTML and binary payloads", () => {
  const zip = (name: string, body = b) => {
    const a = new AdmZip();
    a.addFile(name, body);
    return a.toBuffer();
  };
  const ticket = { path: "", language: "english", season: 2, episode: 3, pack: true };
  expect(subtitleFile(zip("show.S02E03.srt"), ticket).text).toBe(srt);
  expect(() => subtitleFile(zip("show.S02E09.srt"), ticket)).toThrow();
  expect(() => subtitleFile(zip("show.S02E03.srt", Buffer.alloc(500000)), ticket)).toThrow();
  const bad = zip("abcd/S02E03.srt");
  for (let i = bad.indexOf("abcd/"); i >= 0; i = bad.indexOf("abcd/", i + 5)) bad.write("../x/", i);
  expect(() => subtitleFile(bad, ticket)).toThrow();
  for (const body of ["<html>" + srt, "Rar!" + srt, "not subtitles", "\0\0\0"])
    expect(() => subtitleFile(Buffer.from(body), { ...ticket, pack: false })).toThrow();
  expect(subtitleFile(Buffer.from("WEBVTT\n\n00:01.100 --> 00:02.200\nHello\n"), { ...ticket, pack: false }).ext).toBe(".vtt");
});

it("requires a fresh PlanetDP listing test per installation before sending viewing metadata or reusing an old file", async () => {
  const a = client(planetdp).account;
  const other = client(planetdp).account;
  replace("dp", a.id, a);
  replace("dp-other", other.id, other);
  const [record] = records(planetdp, a, q, [{ path: "/subtitle/winter-sub2", language: "english", release: "Winter", filename: "" }]);
  save(a.scope, "session", { ...sessionFor(a.scope), checked: Date.now(), expires: Date.now() + 60000 });
  const mock = get()
    .mockResolvedValueOnce(
      Buffer.from('<table id="subtable"><tr><td><a href="/subtitle/movie-sub1">Movie</a></td><td><img src="/en.png"></td></tr></table>')
    )
    .mockResolvedValueOnce(Buffer.from("<title>PlanetDP</title>"));
  expect(permitted("dp", record.ref!)).toBe(false);
  expect(await searchTracker("dp", a, q, q.wanted)).toEqual([]);
  expect(mock).not.toHaveBeenCalled();
  await testTracker("dp", a);
  expect(mock.mock.calls[0][0]).toBe("/movie/search/?title=tt0120737");
  expect(activeAccounts("dp")).toEqual([a]);
  expect(activeAccounts("dp-other")).toEqual([]);
  expect(permitted("dp", record.ref!)).toBe(true);
  await expect(testTracker("dp", a)).rejects.toMatchObject({ kind: "format" });
  expect(activeAccounts("dp")).toEqual([]);
  expect(permitted("dp", record.ref!)).toBe(false);
});

it("shares work inside a single account only, isolates synced output and deduplicates warm retail copies", async () => {
  const mock = mockHDB();
  const a = client(hdbits).account,
    other = client(hdbits).account;
  replace("alpha", a.id, a);
  replace("beta", other.id, other);
  const search = () => searchTracker("alpha", a, q, q.wanted);
  const [[r], [r2]] = await Promise.all([search(), search()]);
  expect(r.ref).toBe(r2.ref);
  expect(mock.mock.calls[0][1]?.json).toMatchObject({ imdb: { id: "1234567" } });
  expect(await search()).toEqual([r]);
  expect(mock).toHaveBeenCalledTimes(2);
  const [foreign] = await searchTracker("beta", other, q, q.wanted);
  expect(foreign.ref).not.toBe(r.ref);
  const ref = r.ref!;
  const [one, two] = await Promise.all([
    trackerFile("alpha", ref),
    getCachedSubtitleFile(ref, undefined, undefined, { trackerOwner: "alpha" })
  ]);
  expect(mock).toHaveBeenCalledTimes(5);
  expect(one).toEqual(two);
  expect(readFileSync(one.file, "utf8")).toBe(srt);
  expect(JSON.stringify(r)).not.toContain(settings.passkey);
  expect(statistics(a.scope)).toMatchObject({ searches: 1, files: 1, hits: 1 });
  await expect(trackerFile("beta", ref)).rejects.toThrow();
  const key = syncKey(ref, undefined, undefined, "movie");
  expect(syncDir(key)).not.toBe(cachePath("synced"));
  writeFileSync(join(syncDir(key), key + ".json"), JSON.stringify({ anchors: [{}], bySpeech: true }));
  expect(await knownSync(key, "movie")).toBe("speech");
  expect(await knownSync(syncKey(foreign.ref!, undefined, undefined, "movie"), "movie")).toBe("unknown");
  const [ranked] = filterAndRankDubtitles([r], q, { requireDub: false });
  mkdirSync(cachePath("itunes"), { recursive: true });
  writeFileSync(cachePath("itunes", "itmock.srt"), srt);
  const items = [{ subtitle: ranked }, { subtitle: { ...ranked, source: "itunes" as const, ref: "itmock", tracker: undefined } }];
  expect([...(await distinctTracks("alpha", items))]).toEqual([1]);
  writeFileSync(cachePath("itunes", "itmock.srt"), srt.replace("Winter", "Spring"));
  expect((await distinctTracks("alpha", items)).size).toBe(2);
  replace("alpha", a.id);
  expect(permitted("alpha", ref)).toBe(false);
  await expect(trackerFile("alpha", ref)).rejects.toThrow();
  expect(permitted("beta", foreign.ref!)).toBe(true);
});

it.each(["api", "codex"] as const)("gates the %s engine and its cached translations on current permission", async (backend) => {
  mockHDB();
  const a = client(hdbits, { ai: true }).account;
  const owner = "translate-" + backend;
  replace(owner, a.id, a);
  const [row] = await searchTracker(owner, a, q, q.wanted);
  const input = { trackerRef: row.ref, text: srt, ass: false, from: "English", to: "French" };
  const model = vi.fn(async () => JSON.stringify({ cues: [{ id: 1, text: "L’hiver est arrivé." }] }));
  const run = () => translate(owner, input, { ...defaults, backend, mode: "always", model: "fake", codexModel: "fake" }, model);
  expect(await run()).toContain("L’hiver");
  expect(await run()).toContain("00:00:01,001");
  expect(model).toHaveBeenCalledTimes(1);
  replace(owner, a.id, client(hdbits, { ai: false }).account);
  await expect(run()).rejects.toThrow(/expired/);
  expect(model).toHaveBeenCalledTimes(1);
});

it("keeps negative results briefly, handles late work and denies reuse on session expiry", async () => {
  const c = client(hdbits, { retain: false });
  replace("slow", c.account.id, c.account);
  const spy = vi.spyOn(hdbits, "search").mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 875));
    return [];
  });
  const late = vi.fn();
  expect(await Promise.all(trackerLookups("slow", q, q.wanted, undefined, late))).toEqual([[]]);
  expect(late).toHaveBeenCalledOnce();
  await searchTracker("slow", c.account, q, q.wanted);
  await searchTracker("slow", c.account, q, q.wanted);
  expect(spy).toHaveBeenCalledOnce();
  expect(trackerLookups("slow", { ...q, type: "other" }, q.wanted, undefined, late)).toEqual([]);
  expect(trackerLookups("slow", { ...q, imdbId: undefined }, q.wanted, undefined, late)).toEqual([]);
});
it("expires failed logins, trips the circuit on repeated outages and allows revalidation", async () => {
  const c = client(hdbits);
  const a = c.account;
  replace("fails", a.id, a);
  const mock = vi.spyOn(hdbits, "search").mockRejectedValueOnce(new TrackerError("auth")).mockRejectedValue(new Error(settings.passkey));
  const run = () => searchTracker("fails", a, q, q.wanted);
  await expect(run()).rejects.toThrow(/Authentication/);
  await expect(run()).rejects.toThrow(/rate/);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 61000);
  await expect(run()).rejects.toThrow(/unavailable/);
  await expect(run()).rejects.toThrow(/unavailable/);
  expect(sessionFor(a.scope).error).not.toContain(settings.passkey);
  await expect(run()).rejects.toThrow(/rate/);
  vi.setSystemTime(Date.now() + 121000);
  mock.mockResolvedValueOnce([]);
  await run();
  expect(sessionFor(a.scope).failures).toBe(0);
});

it("rejects private DNS, cross-site paths, cancelled requests and exhausted rate windows", async () => {
  const c = client(hdbits);
  await expect(c.get("//attacker.test")).rejects.toThrow();
  await expect(c.get("/\\attacker.test")).rejects.toThrow();
  vi.mocked(lookup).mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }] as never);
  await expect(exchange(new URL(c.account.origin), {}, undefined, c.signal, 1000)).rejects.toThrow(/unavailable/);
  await expect(exchange(new URL(c.account.origin), {}, undefined, AbortSignal.abort(), 1000)).rejects.toThrow();
  c.session.calls = Array(24).fill(Date.now());
  await expect(c.get("/test")).rejects.toThrow(/limit/);
});
it("serves protected links through Express, respects opt-in and denies foreign, cleared and disabled downloads", async () => {
  const mock = mockHDB();
  const app = createApp().listen(0);
  await new Promise((resolve) => app.once("listening", resolve));
  const base = "http://127.0.0.1:" + (app.address() as AddressInfo).port;
  const native = globalThis.fetch;
  vi.stubGlobal("fetch", async () => Response.json({}));
  const prefix = (installation: string) =>
    "/" +
    sealSettings({
      installation,
      languages: ["English Subtitles", "French"],
      itunes: true,
      allowMachine: false,
      hearingImpaired: "include",
      gestdown: false,
      animetosho: false,
      thesubtitledb: false,
      tsukihime: false,
      aninzb: false
    });
  const p = prefix("tracker-one"),
    owner = ownerOf(p);
  save(owner, "settings", { ...defaults, backend: "api", mode: "always", model: "test", key: "test" });
  const url = base + p + "/configure/trackers";
  const send = (action: string, values: object = {}, origin = base, id = "hdbits") =>
    native(url, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action, id, values })
    });
  const list = async () =>
    (await (await native(base + p + "/subtitles/movie/" + q.id + ".json")).json()).subtitles as { label: string; url: string }[];
  try {
    expect((await native(url)).status).toBe(200);
    expect((await send("save", settings, "https://wrong.test")).status).toBe(403);
    expect(accounts(owner)).toEqual([]);
    const response = await send("save", settings);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(settings.passkey);
    const kept = accounts(owner);
    const retired = ["avistaz", "cinemaz"].map((id) => ({
      ...client(hdbits).account,
      id,
      credentials: { cookie: "old-session" },
      pages: "old-page"
    }));
    const kg = client(karagarga).account;
    const [oldSub] = records(karagarga, kg, q, [{ path: "/old", language: "english", release: "Winter", filename: "" }]);
    save(kg.scope, "session", { checked: Date.now(), expires: Date.now() + 60000, cookies: {} });
    save(owner, "tracker-accounts", [...kept, ...retired, kg]);
    expect(permitted(owner, oldSub.ref!)).toBe(false);
    expect(await searchTracker(owner, kg, q, q.wanted)).toEqual([]);
    for (const action of ["save", "test"]) expect((await send(action, settings, base, kg.id)).status).toBe(400);
    save(retired[0].scope, "session", { cookies: { main: { auth: "secret" } } });
    expect(activeAccounts(owner)).toEqual(kept);
    const status = await (await send("status")).json();
    expect(status.retired).toBe(true);
    expect(JSON.stringify(status.providers)).not.toMatch(/avistaz|cinemaz|karagarga|old-session|old-page/i);
    expect((await (await send("purge-retired")).json()).retired).toBe(false);
    expect(accounts(owner)).toEqual([...kept, kg]);
    expect((await (await send("status")).json()).inactive).toBe(true);
    expect((await (await send("purge-inactive")).json()).inactive).toBe(false);
    expect(sessionFor(kg.scope).checked).toBeUndefined();
    expect(accounts(owner)).toEqual(kept);
    expect(sessionFor(retired[0].scope).cookies).toEqual({});
    const encrypted = readFileSync(cachePath("private", cacheKey(owner), cacheKey("tracker-accounts")));
    expect(encrypted.includes(settings.passkey)).toBe(false);
    const rows = await list();
    expect(rows.map((r) => r.label)).toEqual([expect.stringContaining("HDBits")]);
    expect(JSON.stringify(rows)).not.toMatch(/passkey|hdbits\.org|\.php/);
    const url1 = rows[0].url;
    expect((await native(url1.replace(p, prefix("tracker-two")))).status).toBe(404);
    const file = await native(url1);
    expect(await file.text()).toContain("Winter has come");
    expect(file.headers.get("cache-control")).toContain("no-store");
    expect(mock).toHaveBeenCalledTimes(3);
    await send("clear");
    expect((await native(url1)).status).toBe(404);
    await send("save", { ...settings, ai: true });
    const newRows = await list();
    expect(newRows.some((r) => r.label.includes("AI translation"))).toBe(true);
    await send("save", { ...settings, enabled: false });
    expect((await native(newRows[0].url)).status).toBe(404);
    expect((await native(newRows[1].url)).status).toBe(410);
    await send("remove");
    expect(accounts(owner)).toEqual([]);
  } finally {
    app.close();
  }
});

it("isolates cookie jars, refuses redirects, handles 429 and honors a failed auth status even with rows", async () => {
  const a = client(karagarga, { username: "jar-user" }).account;
  const reply = (status: number, cookies: string[] = []) => ({ status, cookies, retry: "120", data: Buffer.from("<html>ok</html>") });
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply(200, ["pass=secret; Secure; HttpOnly"]))
    .mockResolvedValueOnce(reply(200, ["session_id=forumsecret; Secure"]))
    .mockResolvedValueOnce(reply(302))
    .mockResolvedValueOnce(reply(429));
  const c = new Client(a, karagarga, new AbortController().signal, send);
  await c.get("/one");
  await c.get("/two", { forum: true });
  expect(send.mock.calls[1][1].Cookie).toBeUndefined();
  await expect(c.get("/redirect")).rejects.toThrow(/Authentication/);
  expect(send.mock.calls[2][1].Cookie).toBe("pass=secret");
  await expect(c.get("/limited")).rejects.toThrow(/limit/);
  expect(c.session.until - Date.now()).toBeGreaterThan(110000);
  await expect(c.get("/again")).rejects.toThrow(/limit/);
  expect(send).toHaveBeenCalledTimes(4);
  const api = client(hdbits);
  vi.spyOn(api, "json").mockResolvedValue({ status: 5, data: [entry] });
  await expect(hdbits.connect(api)).rejects.toThrow(/Authentication/);
});
it("denies stale cached content then refreshes authorization, with isolated temporary workspaces", async () => {
  const mock = mockHDB();
  const a = client(hdbits, { retain: false }).account;
  replace("short", a.id, a);
  const search = () => searchTracker("short", a, q, q.wanted);
  const [row] = await search();
  const file = await trackerFile("short", row.ref!);
  expect(file.file).not.toContain(dir);
  expect(permitted("short", row.ref!, true)).toBe(false);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 610000);
  expect(permitted("short", row.ref!)).toBe(false);
  await search();
  expect(permitted("short", row.ref!)).toBe(true);
  expect(mock).toHaveBeenCalledTimes(5);
  replace("short", a.id);
  expect(() => readFileSync(file.file)).toThrow();
});

it("chooses the correct region in a multilingual pack, including a smaller translation", () => {
  const zip = new AdmZip();
  zip.addFile("movie.pt-PT.srt", Buffer.from(srt.replace("Winter has come.", "Wrong regional variant, longer release.")));
  zip.addFile("movie.pt-BR.srt", Buffer.from(srt.replace("Winter has come.", "O inverno chegou.")));
  expect(subtitleFile(zip.toBuffer(), { path: "", language: "portuguese (br)" }).text).toContain("O inverno");
  expect(() => subtitleFile(zip.toBuffer(), { path: "", language: "english" })).toThrow();
});

it("accepts the YIFY root for connection checks without accepting protocol-relative redirects", async () => {
  const account = client(yify).account;
  const send = vi.fn<typeof exchange>().mockResolvedValue({ status: 200, cookies: [], data: Buffer.from("<html>Index</html>") });
  const c = new Client(account, yify, new AbortController().signal, send);
  await yify.connect(c);
  expect(send.mock.calls[0][0].href).toBe(yify.origin + "/");
  await expect(c.get("//attacker.test")).rejects.toThrow();
  expect(send).toHaveBeenCalledOnce();
});
