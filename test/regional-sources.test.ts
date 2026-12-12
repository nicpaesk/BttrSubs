import { afterAll, afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { config } from "../src/config.js";
import { cacheKey, cachePath } from "../src/cache.js";
import { qualityTier } from "../src/quality.js";
import { Client, exchange } from "../src/trackers/client.js";
import { parseAccount, permitted, providers, replace } from "../src/trackers/accounts.js";
import { trackerFile, searchTracker } from "../src/trackers/index.js";
import { records } from "../src/trackers/search.js";
import { attachmentFile } from "../src/trackers/files.js";
import type { Provider, Query } from "../src/trackers/model.js";
import { jimaku } from "../src/trackers/jimaku.js";
import { scs } from "../src/trackers/scs.js";
import { titlovi } from "../src/trackers/titlovi.js";
import { subsro } from "../src/trackers/subsro.js";
import { altyazidb } from "../src/trackers/altyazidb.js";
import { napisy24 } from "../src/trackers/napisy24.js";
import { betaseries } from "../src/trackers/betaseries.js";
import { tvsubtitles } from "../src/trackers/tvsubtitles.js";

const dir = mkdtempSync(join(tmpdir(), "bttr-regional-"));
Object.assign(config, { configSecret: "a synthetic test secret for private subtitles", cacheDir: dir });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());
const key = "synthetic-key";
const token = "synthetic-manifest-token";
const settings = (p: Provider) => ({
  username: "private-viewer",
  password: "secret-value",
  key,
  manifest: p.origin + "/" + token + "/manifest.json",
  enabled: true,
  permission: true
});
const account = (p: Provider) => parseAccount(p, settings(p));
const client = (p: Provider) => new Client(account(p), p, AbortSignal.timeout(10000));
const film: Query = {
  id: "tt1234567",
  imdbId: "tt1234567",
  type: "movie",
  titles: ["Glass"],
  year: 1970,
  tmdb: 13,
  wanted: ["japanese", "french", "english", "romanian", "turkish", "polish", "serbian"]
};
const ep: Query = { ...film, type: "series", season: 2, episode: 5 };
const buf = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v));
const srt = buf("1\n00:00:01,000 --> 00:00:02,000\nHello there.\n");
const reply = (data: Buffer, status = 200) => ({ status, data, cookies: [] });
const zip = (name: string) => {
  const a = new AdmZip();
  a.addFile(name, srt);
  return a.toBuffer();
};

it("registers independent opt-ins and limits access by language and media", () => {
  for (const p of [jimaku, scs, titlovi, subsro, altyazidb, napisy24, betaseries, tvsubtitles]) {
    expect(providers).toContain(p);
    expect(parseAccount(p, { ...settings(p), enabled: false }).enabled).toBe(false);
    expect(() => parseAccount(p, { ...settings(p), permission: false })).toThrow(/authorization/);
    if (p !== tvsubtitles) expect(() => parseAccount(p, {})).toThrow();
  }
  expect(jimaku.accepts!("movie", ["french"])).toBe(false);
  expect(betaseries.accepts!("movie", film.wanted)).toBe(false);
  expect(tvsubtitles.accepts!("movie", film.wanted)).toBe(false);
  expect(napisy24.accepts!("movie", film.wanted, film)).toBe(false);
});

it("Jimaku filters on exact TMDB type and ID, keeps alternate releases and limits keys to its API", async () => {
  const file = (name: string) => ({ name, url: jimaku.origin + "/entry/7/download/" + encodeURIComponent(name), size: 50 });
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(
      reply(
        buf([
          { id: 7, tmdb_id: "movie:13" },
          { id: 2, tmdb_id: "tv:13" },
          { id: 8, tmdb_id: "movie:13", flags: { unverified: true } }
        ])
      )
    )
    .mockResolvedValueOnce(
      reply(
        buf([
          file("硝子.ja.srt"),
          file("Glass.WEB.ass"),
          file("Glass.idx"),
          { ...file("Glass.srt"), url: "https://other.invalid/entry/7/download/Glass.srt" }
        ])
      )
    )
    .mockResolvedValueOnce(reply(srt));
  const c = new Client(account(jimaku), jimaku, AbortSignal.timeout(10000), send);
  const files = await jimaku.search(c, film);
  expect(files.map((f) => f.filename)).toEqual(["硝子.ja.srt", "Glass.WEB.ass"]);
  expect(send.mock.calls[0][0].searchParams.get("tmdb_id")).toBe("movie:13");
  expect(send.mock.calls[1][1].Authorization).toBe(key);
  expect(await jimaku.download(c, files[0].path)).toEqual(srt);
  expect(send.mock.calls[2][1].Authorization).toBeUndefined();
  expect(JSON.stringify(files)).not.toContain(key);
  await expect(jimaku.search(c, { ...film, tmdb: undefined })).rejects.toMatchObject({ kind: "identity" });
});
it("Jimaku rejects conflicting season markers even when the episode API suggests a file", async () => {
  const c = client(jimaku);
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf([]))
    .mockResolvedValueOnce(buf([{ id: 20, tmdb_id: "tv:13" }]))
    .mockResolvedValueOnce(
      buf(
        ["Glass.S02E05.srt", "Glass.S01E05.srt", "Glass.05.srt", "Glass.S02E06.srt"].map((name) => ({
          name,
          url: "/entry/20/download/" + name
        }))
      )
    );
  expect((await jimaku.search(c, ep)).map((f) => f.filename)).toEqual(["Glass.S02E05.srt"]);
  expect(get.mock.calls.at(-1)?.[0]).toBe("/api/entries/20/files?episode=5");
});

for (const p of [scs, titlovi]) {
  it(p.name + " validates personal manifests, rejects login tracks and keeps private URLs out of metadata", async () => {
    for (const manifest of [
      p.origin + "/manifest.json",
      "http://127.0.0.1/a/manifest.json",
      p.origin + ".other.invalid/a/manifest.json",
      p.origin + "/../x/manifest.json"
    ]) {
      expect(() => parseAccount(p, { manifest })).toThrow();
    }
    const c = client(p);
    const own = "/" + token + "/download/opaque.srt";
    const get = vi
      .spyOn(c, "get")
      .mockResolvedValueOnce(buf({ resources: ["subtitles"], name: "Demo Official" }))
      .mockResolvedValueOnce(buf({ resources: [{ name: "subtitles" }] }))
      .mockResolvedValueOnce(
        buf({
          subtitles: [
            { lang: "eng", id: token, url: p.origin + own, label: token },
            { lang: "eng", url: "https://bad.invalid" + own },
            { lang: "eng", url: p.origin + "/files/login.vtt" },
            { lang: "eng", url: p.origin + own, label: "Glass.S02E06" }
          ]
        })
      )
      .mockResolvedValueOnce(srt)
      .mockResolvedValueOnce(buf("1\n00:00:01,000 --> 00:00:02,000\nSCS: No Subtitles Found"));
    await expect(p.connect(c)).rejects.toMatchObject({ kind: "auth" });
    await p.connect(c);
    const files = await p.search(c, { ...ep, filename: "/private/Glass.mkv", videoHash: "0000111122223333", videoSize: "2000000" });
    expect(files).toHaveLength(1);
    const query = get.mock.calls[2][0];
    expect(query).toContain("/subtitles/series/tt1234567:2:5/filename=Glass.mkv&videoHash=0000111122223333&videoSize=2000000.json");
    expect(JSON.stringify(records(p, c.account, ep, files))).not.toContain(token);
    expect(await p.download(c, files[0].path)).toEqual(srt);
    await expect(p.download(c, files[0].path)).rejects.toMatchObject({ kind: "missing" });
  });
}

it("isolates SCS searches by file hash, protects stored credentials and revokes playable and AI access", async () => {
  const a = parseAccount(scs, { ...settings(scs), ai: true, retain: true });
  replace("alice", scs.id, a);
  const mock = vi
    .spyOn(Client.prototype, "get")
    .mockImplementation(async (path) =>
      path.includes("/download/") ? srt : buf({ subtitles: [{ lang: "eng", url: scs.origin + "/" + token + "/download/opaque.srt" }] })
    );
  const search = (hash: string) => searchTracker("alice", a, { ...film, videoHash: hash }, film.wanted);
  const [[first], [same]] = await Promise.all([search("0000111122223333"), search("0000111122223333")]);
  expect(first.ref).toBe(same.ref);
  await search("9999111122223333");
  expect(mock).toHaveBeenCalledTimes(2);
  expect(readFileSync(cachePath("private", cacheKey("alice"), cacheKey("tracker-accounts"))).includes(token)).toBe(false);
  expect(permitted("alice", first.ref!, true)).toBe(true);
  expect(permitted("bob", first.ref!, true)).toBe(false);
  const result = await trackerFile("alice", first.ref!);
  expect(readFileSync(result.file)).toEqual(srt);
  replace("alice", a.id);
  await expect(trackerFile("alice", first.ref!)).rejects.toMatchObject({ kind: "missing" });
});

it("Subs.ro uses a private header, filters IMDb conflicts, retains credit and retrieves by numeric ID", async () => {
  const row = {
    id: 77,
    type: "movie",
    language: "ro",
    translator: "Ada",
    description: "Glass.WEB",
    imdbid: "1234567",
    downloadLink: "https://other.invalid"
  };
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply(buf({ quota: { quota_type: "api_key", remaining_quota: 4 } })))
    .mockResolvedValueOnce(reply(buf({ items: [row, { ...row, imdbid: "tt2222222" }, { ...row, type: "series" }] })))
    .mockResolvedValueOnce(reply(srt));
  const c = new Client(account(subsro), subsro, AbortSignal.timeout(10000), send);
  await subsro.connect(c);
  const files = await subsro.search(c, film);
  expect(files).toEqual([expect.objectContaining({ language: "romanian", credit: "Ada", path: "/v1.0/subtitle/77/download" })]);
  expect(await subsro.download(c, files[0].path)).toEqual(srt);
  for (const [url, headers] of send.mock.calls) {
    expect(headers["X-Subs-Api-Key"]).toBe(key);
    expect(url.href).not.toContain(key);
    expect(url.origin).toBe(subsro.origin);
  }
});
it("Subs.ro only accepts a verified episode inside a season archive", async () => {
  const c = client(subsro);
  vi.spyOn(c, "get").mockResolvedValueOnce(
    buf({
      items: ["Glass.S02E05", "Glass.S02E06", "Glass Sezonul 2", "Glass"].map((title, i) => ({
        id: i + 1,
        type: "series",
        title,
        language: "ro"
      }))
    })
  );
  const files = await subsro.search(c, ep);
  expect(files.map((f) => f.pack)).toEqual([false, true]);
  await expect(attachmentFile(zip("Glass.S02E06.srt"), { ...files[1], season: 2, episode: 5 }, c.signal)).rejects.toThrow();
});
it("AltyazıDB evaluates episode and pack separately and never upgrades machine credits", async () => {
  const c = client(altyazidb);
  const row = {
    id: 57,
    language: "tr",
    season: 2,
    episode: "5",
    ai_ceviri: 1,
    translator: "Ada",
    hearing_impaired: 1,
    versions: [{ file: "Glass.S02E05.WEB" }]
  };
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf({ data: [row, { ...row, episode: "6" }] }))
    .mockResolvedValueOnce(buf({ data: [{ ...row, id: 61, episode: "PAKET", is_package: 1, ai_ceviri: 0 }] }))
    .mockResolvedValueOnce(srt);
  const files = await altyazidb.search(c, ep);
  expect(get.mock.calls[1][0]).toContain("episode=PAKET");
  expect(files.map((f) => f.path)).toEqual(["/api/v1/subtitle?sub_id=57", "/api/v1/subtitle?sub_id=61&season=2&episode=5"]);
  expect(files[0].sdh).toBe(true);
  expect(records(altyazidb, c.account, ep, files).map((r) => qualityTier(r))).toEqual([-1, 2]);
  expect(await altyazidb.download(c, files[1].path)).toEqual(srt);
});

it("Napisy24 requires a hash and byte size, posts the basename only and isolates the returned ZIP", async () => {
  const c = client(napisy24);
  const data = Buffer.concat([buf("OK-2|napisId:22|imdb:1234567||"), zip("Glass.pl.srt")]);
  const get = vi.spyOn(c, "get").mockResolvedValueOnce(data).mockResolvedValueOnce(buf("login error"));
  const q = { ...film, filename: "/private/Glass.mkv", videoHash: "aaaaaaaa12345678", videoSize: "1000000" };
  expect(await napisy24.search(c, film)).toEqual([]);
  const [file] = await napisy24.search(c, q);
  expect(get.mock.calls[0][1]?.form).toMatchObject({
    fn: "Glass.mkv",
    fh: q.videoHash,
    fs: q.videoSize,
    ua: "private-viewer",
    ap: "secret-value"
  });
  expect(records(napisy24, c.account, q, [file])[0].hashMatch).toBe(true);
  expect(await napisy24.download(c, file.path)).toEqual(data.subarray(data.indexOf("||") + 2));
  await expect(napisy24.download(client(napisy24), file.path)).rejects.toMatchObject({ kind: "missing" });
  await expect(napisy24.connect(c)).rejects.toMatchObject({ kind: "auth" });
});

it("BetaSeries resolves only the requested episode and never sends its API key to the file host", async () => {
  const row = { id: 54, language: "VF", file: "Glass.S02E05.WEB.srt", url: "https://www.betaseries.com/srt/54" };
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply(buf({ show: { id: 5, imdb_id: film.imdbId } })))
    .mockResolvedValueOnce(
      reply(
        buf({
          episodes: [
            { id: 2, season: 2, episode: 4 },
            { id: 3, season: 2, episode: 5 }
          ]
        })
      )
    )
    .mockResolvedValueOnce(
      reply(buf({ subtitles: [row, { ...row, url: "https://bad.invalid/srt/54" }, { ...row, file: "Glass.S01E05.srt" }] }))
    )
    .mockResolvedValueOnce(reply(srt));
  const c = new Client(account(betaseries), betaseries, AbortSignal.timeout(10000), send);
  const files = await betaseries.search(c, ep);
  expect(files).toHaveLength(1);
  expect(send.mock.calls[2][0].searchParams.get("id")).toBe("3");
  expect(send.mock.calls[2][1]["X-BetaSeries-Key"]).toBe(key);
  expect(await betaseries.download(c, files[0].path)).toEqual(srt);
  expect(send.mock.calls[3][0].href).toBe(row.url);
  expect(JSON.stringify(send.mock.calls[3][1])).not.toContain(key);
});

it("TVsubtitles matches year and episode and follows a literal, same-site countdown ZIP without evaluating script", async () => {
  const c = client(tvsubtitles);
  const show = (year: number, id: number) =>
    '<tr><td>1</td><td><a href="tvshow-' + id + '-4.html">Glass</a></td><td></td><td></td><td></td><td>' + year + "-1975</td></tr>";
  const page =
    "<script>var timerFIG = 1; var timer = setInterval(\"startTimer()\",1000);var s1= 'files/';var s2= 'Glass';var s3= '_2x05';var s4= '.zip';document.location = s1+s2+s3+s4;</script>";
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf("<table>" + show(2020, 42) + show(1970, 91) + "</table>"))
    .mockResolvedValueOnce(buf('<h2>Glass</h2><table><tr><td>2x05</td><td><a href="episode-51.html">X</a></td></tr></table>'))
    .mockResolvedValueOnce(
      buf('<h2>Glass 2x05</h2><a href="/subtitle-11.html"><h5><img src="images/flags/fr.gif">Glass 2x05 (WEB)</h5></a>')
    );
  const [file] = await tvsubtitles.search(c, ep);
  expect(get.mock.calls[1][0]).toBe("/tvshow-91-2.html");
  expect(file.language).toBe("french");
  const detail = buf('<a href="download-11.html">Download</a>');
  get.mockResolvedValueOnce(detail).mockResolvedValueOnce(buf(page.replace("files/", "https://bad.invalid/")));
  await expect(tvsubtitles.download(c, file.path)).rejects.toMatchObject({ kind: "format" });
  const data = zip("Glass.2x05.srt");
  get.mockResolvedValueOnce(detail).mockResolvedValueOnce(buf(page)).mockResolvedValueOnce(data);
  expect(await tvsubtitles.download(c, file.path)).toEqual(data);
  expect(get.mock.calls.at(-1)?.[0]).toBe("/files/Glass_2x05.zip");
});

it("stops a provider on rate limits without leaking credentials or retrying", async () => {
  const send = vi.fn<typeof exchange>().mockResolvedValue(reply(buf("private"), 429));
  const c = new Client(account(altyazidb), altyazidb, AbortSignal.timeout(6000), send);
  await expect(altyazidb.connect(c)).rejects.toMatchObject({ kind: "limited" });
  await expect(altyazidb.connect(c)).rejects.toMatchObject({ kind: "limited" });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][1]["X-API-Key"]).toBe(key);
});
