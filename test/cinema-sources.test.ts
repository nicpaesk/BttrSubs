import { it, expect, vi, afterAll, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { config } from "../src/config.js";
import { parseAccount, providers } from "../src/trackers/accounts.js";
import { Client, sessionFor, exchange } from "../src/trackers/client.js";
import type { Query } from "../src/trackers/model.js";
import { records } from "../src/trackers/search.js";
import { subtitleFile } from "../src/trackers/files.js";

const dir = mkdtempSync(join(tmpdir(), "bttr-cinema-"));
Object.assign(config, { configSecret: "a long and synthetic isolated test key for trackers", cacheDir: dir });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());
const movie: Query = {
  type: "movie",
  id: "tt1234567",
  imdbId: "tt1234567",
  year: 1950,
  titles: ["Example"],
  wanted: ["french", "english", "spanish", "portuguese (br)"]
};
const ep: Query = { ...movie, type: "series", season: 1, episode: 2 };
const srt = "1\n00:00:00,000 --> 00:00:01,000\nHello there\n";
const settings = {
  enabled: true,
  permission: true,
  email: "test@example.com",
  username: "viewer",
  password: "secret pass",
  token: "testtoken-123"
};
function mock(id: string, transport?: typeof exchange) {
  const p = providers.find((p) => p.id === id)!;
  const c = new Client(parseAccount(p, settings), p, AbortSignal.timeout(14000), transport);
  return { p, c };
}
const buffer = (data: unknown) => Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
const response = (data: unknown, status = 200, location?: string, cookies: string[] = []) => ({
  status,
  data: buffer(data),
  cookies,
  location
});
it("requires authorization for all ten additions, including public sites", () => {
  for (const id of [
    "moviesubtitles",
    "soustitres",
    "argenteam",
    "legendei",
    "legendasnet",
    "subtitulamos",
    "subtis",
    "subf2m",
    "pipocas",
    "assrt"
  ]) {
    const { p } = mock(id);
    expect(parseAccount(p, { ...settings, enabled: false }).enabled).toBe(false);
    expect(() => parseAccount(p, { ...settings, permission: false })).toThrow(/authorization/);
    if (Object.keys(p.fields).length) expect(() => parseAccount(p, {})).toThrow();
  }
});
it("checks movie year and alternative title in the correct alphabetic directory and caches it", async () => {
  const { p, c } = mock("moviesubtitles");
  const row = (id: number, year: number) =>
    '<a href="movie-' + id + '.html" class="ma"><div class="mname">Example, The (A Sample)</div><div class="myear">' + year + "</div></a>";
  const page =
    '<h2>Example, The (A Sample) (1950)</h2><a href="/subtitle-11.html"><img src="images/flags/br.gif" alt="br"><b>Sample 1950</b></a>';
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buffer(row(1, 1990) + row(2, 1950)))
    .mockResolvedValue(buffer(page));
  const q = { ...movie, titles: ["The Example"] };
  for (let i = 0; i < 2; i++) expect(await p.search(c, q)).toMatchObject([{ language: "portuguese (br)", path: "/download-11.html" }]);
  expect(get.mock.calls.map((v) => v[0])).toEqual(["/movies-E.html", "/movie-2.html", "/movie-2.html"]);
});
it("rejects foreign file redirects and stops without following a challenge", async () => {
  for (const result of [response("", 302, "https://127.0.0.1/files/a.zip"), response("<title>Just a moment...</title>")]) {
    const fn = vi.fn(async () => result);
    const { p, c } = mock("moviesubtitles", fn);
    await expect(p.download(c, "/download-1.html")).rejects.toMatchObject({ kind: "blocked" });
    expect(fn).toHaveBeenCalledTimes(1);
  }
});
it("preserves both tracks from a single Sous-Titres bilingual ZIP", async () => {
  const { p, c } = mock("soustitres");
  const search = '<li class="serie"><h3><a href="series/show.html">Example</a></h3></li>';
  const row = (episode: string) =>
    '<a class="subList" href="download/ab/' +
    episode +
    '.zip"><span class="episodenum">' +
    episode +
    '</span><span class="lang"><img alt="en"><img alt="fr"></span></a>';
  vi.spyOn(c, "get")
    .mockResolvedValueOnce(buffer(search))
    .mockResolvedValue(buffer('<h1 id="serieTitle"><span class="float">Example</span></h1>' + row("1×02") + row("1×03")));
  const hits = await p.search(c, ep);
  expect(hits.map((v) => v.language)).toEqual(["english", "french"]);
  expect(new Set(records(p, c.account, ep, hits).map((v) => v.ref)).size).toBe(2);
  const zip = new AdmZip();
  zip.addFile("Test.S01E02.fr.srt", buffer(srt.replace("Hello there", "Bonjour")));
  zip.addFile("Test.S01E02.en.srt", buffer(srt));
  expect(subtitleFile(zip.toBuffer(), { path: "", language: "french", season: 1, episode: 2 }).text).toContain("Bonjour");
});
it("skips ambiguous series in Sous-Titres search", async () => {
  const { p, c } = mock("soustitres");
  vi.spyOn(c, "get").mockResolvedValue(
    buffer([1, 2].map((n) => '<li class="serie"><h3><a href="series/show' + n + '.html">Example</a></h3></li>').join(""))
  );
  expect(await p.search(c, ep)).toEqual([]);
});
it("keeps unique Argenteam archives and omits remakes, episode mismatches and foreign links", async () => {
  const { p, c } = mock("argenteam");
  const row = (name: string, id: number) => '<tr><td><a href="subs/E/E-aRGENTeaM-' + id + '.zip">' + name + "</a></td></tr>";
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValue(
      buffer(
        "<table>" +
          ["Example(1950)", "Example (1950)", "Example(1951)", "Example (1950) S01E02", "Example(1950) S01E03"].map(row).join("") +
          row("Example(1950)", 9).replace("subs/", "https://evil.invalid/subs/") +
          "</table>"
      )
    );
  expect(await p.search(c, movie)).toHaveLength(2);
  expect(await p.search(c, ep)).toMatchObject([{ community: true, path: "/subs/E/E-aRGENTeaM-3.zip" }]);
  expect(await p.search(c, { ...movie, year: 2025 })).toEqual([]);
  expect(get).toHaveBeenCalledTimes(2);
});
it("uses the official Legendas.net JWT, refreshes once and refuses a quota notice with HTTP 200", async () => {
  const sessions: string[] = [];
  const path = "/api/v1/download/tv/S.srt?movie_id=21&legenda_id=10";
  const { p, c } = mock("legendasnet", async (url, headers, body) => {
    expect(url.host).toBe("legendas.net");
    expect(url.search).not.toContain("secret");
    if (url.pathname.endsWith("/login")) {
      expect(JSON.parse(body!)).toEqual({ email: settings.email, password: settings.password });
      const jwt = "test.jwt.number." + sessions.length;
      sessions.push(jwt);
      return response({ access_token: jwt });
    }
    expect(headers.Authorization).toBe("Bearer " + sessions.at(-1));
    expect(body).toBeUndefined();
    if (sessions.length === 1) return response({}, 401);
    if (url.pathname.includes("/download/")) return response({ message: "quota exceeded" });
    expect(url.searchParams.get("tv_episode")).toBe("2");
    expect(url.searchParams.get("imdb_id")).toBe(movie.imdbId);
    return response({ tv_shows: [1, 2].map((episode) => ({ id: 10, season: 1, episode, path, release_name: "Example" })) });
  });
  await p.connect(c);
  expect(await p.search(c, ep)).toMatchObject([{ language: "portuguese (br)", path }]);
  c.persist();
  expect(sessionFor(c.account.scope).jwt).toBe(sessions[1]);
  expect(sessionFor(mock("legendasnet").c.account.scope).jwt).toBeUndefined();
  await expect(p.download(c, path)).rejects.toMatchObject({ kind: "limited" });
  expect(sessions).toHaveLength(2);
});
it("matches only PT-BR Legendei releases with correct year and a post-specific download", async () => {
  const { p, c } = mock("legendei");
  const link = (lang: string, y: number) =>
    '<a title="Legenda para Filme · ' + lang + " · Example " + y + ' BRRip" href="/example-1950/"></a>';
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buffer(link("Português do Brasil", 1950) + link("English", 1950) + link("Português do Brasil", 1970)))
    .mockResolvedValue(buffer('<p class="post-attachment"><a href="/other/?download=1"></a></p>'));
  const hits = await p.search(c, movie);
  expect(hits).toHaveLength(1);
  await expect(p.download(c, hits[0].path)).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(2);
});
it("checks the Subtitulamos episode after navigation and keeps its Spanish variant", async () => {
  const { p, c } = mock("subtitulamos");
  const page = (ep: number) =>
    '<div id="show-name"><h1>Example</h1></div><div id="episode-numbers">(1x0' +
    ep +
    ')</div><div id="season-choices"><a class="choice selected" href="/episodes/1/first">1</a></div><div id="episode-choices"><a class="choice selected" href="/episodes/2/second">2</a></div><div class="language-container"><div class="language-name">Español (Latinoamérica)</div><div class="version-container"><a href="/subtitles/345/download"></a></div></div>';
  vi.spyOn(c, "json").mockResolvedValue([{ show_id: 99, show_name: "Example" }]);
  vi.spyOn(c, "get")
    .mockResolvedValueOnce(buffer(page(3)))
    .mockResolvedValue(buffer(page(2)));
  expect(await p.search(c, ep)).toEqual([]);
  expect(await p.search(c, ep)).toMatchObject([{ language: "spanish", release: expect.stringContaining("Latinoamérica") }]);
});
it("rejects sequel filenames even with matching Subt.is IMDb, and keeps a genuine alternative", async () => {
  const { p, c } = mock("subtis");
  const data = (name: string) =>
    buffer({
      title: { type: "movie", imdb_id: "1234567", year: 1950 },
      subtitle: {
        id: 123,
        is_valid: false,
        preview: [{ id: 2 }],
        title_file_name: name + ".mkv",
        subtitle_file_name: name + ".srt",
        subtitle_link: p.origin + "/v1/subtitle/link/123"
      }
    });
  const get = vi.spyOn(c, "get").mockResolvedValue(data("Example.Reloaded.1955"));
  const q = { ...movie, filename: "folder/Example.1950.mkv" };
  expect(await p.search(c, q)).toEqual([]);
  get.mockResolvedValueOnce(Buffer.alloc(0)).mockResolvedValueOnce(data("Example.1950"));
  expect(await p.search(c, q)).toMatchObject([{ language: "spanish", hashMatch: false }]);
  expect(get.mock.calls[0][0]).not.toContain("folder");
});
it("restricts redirects to the known Subt.is subtitle bucket", async () => {
  const { p, c } = mock("subtis", async () => response("", 302, "https://yelhsmnvfyyjuamxbobs.supabase.co/admin"));
  await expect(p.download(c, "/v1/subtitle/link/1")).rejects.toMatchObject({ kind: "blocked" });
});
it("uses SubF2M direct pages with verified IMDb and no search endpoint", async () => {
  const { p, c } = mock("subf2m");
  const page = (id: string) =>
    buffer(
      '<div class="header"><a href="https://www.imdb.com/title/' +
        id +
        '">IMDb</a></div><li class="item"><ul class="scrolllist"><li>Example 1950</li></ul><a class="download" href="/subtitles/example/brazillian-portuguese/123"></a></li>'
    );
  const get = vi.spyOn(c, "get").mockResolvedValueOnce(page("tt0000001")).mockResolvedValueOnce(page(movie.imdbId));
  expect(await p.search(c, movie)).toEqual([]);
  expect(await p.search(c, movie)).toMatchObject([{ language: "portuguese (br)" }]);
  expect(get.mock.calls.every(([url]) => url === "/subtitles/example")).toBe(true);
});
it("keeps Pipocas CSRF and session cookies inside the authorized account", async () => {
  const { p, c } = mock("pipocas", async (url, h, b) => {
    if (url.pathname === "/login" && !b)
      return response('<meta name="csrf-token" content="synthetic">', 200, undefined, ["csrf=abc; Secure"]);
    if (b) {
      expect(h.Cookie).toBe("csrf=abc");
      expect(new URLSearchParams(b).get("_token")).toBe("synthetic");
      return response("", 302, "/", ["session=xyz; Secure"]);
    }
    expect(h.Cookie).toContain("session=xyz");
    if (url.pathname === "/") return response('<a href="/logout">Logout</a>');
    if (url.pathname === "/legendas") return response('<a class="text-dark no-decoration" href="/legendas/info/21">E</a>');
    return response('<h3 class="title"><span class="font-normal">Example 1950</span></h3><a href="/legendas/download/88">Download</a>');
  });
  expect(await p.search(c, { ...movie, wanted: ["english"] })).toMatchObject([{ language: "english", path: "/legendas/download/88" }]);
  c.persist();
  expect(mock("pipocas").c.jar()).toEqual({});
});
it("does not submit credentials when a Pipocas login challenge is present", async () => {
  const fn = vi.fn(async () => response('<div class="g-recaptcha"></div>'));
  const { p, c } = mock("pipocas", fn);
  await expect(p.connect(c)).rejects.toMatchObject({ kind: "blocked" });
  expect(fn).toHaveBeenCalledTimes(1);
});
it("ASSRT requires an explicit English label, selects the requested member and strips bearer headers", async () => {
  const { p, c } = mock("assrt", async (url, h) => {
    if (url.host === "file0.assrt.net") {
      expect(h.Authorization).toBeUndefined();
      return response(srt);
    }
    expect(h.Authorization).toBe("Bearer " + settings.token);
    expect(url.search).not.toContain(settings.token);
    if (url.pathname.endsWith("search"))
      return response({
        status: 0,
        sub: {
          subs: [
            { fileid: 8, videoname: "Example.S01E02", m_langn: "langeng" },
            { id: 7, videoname: "Example.S01E02", lang: { langlist: { langdou: true } } }
          ]
        }
      });
    return response({
      status: 0,
      sub: {
        subs: [
          {
            id: 8,
            filelist: [
              { f: "Example.S01E01.en.srt", url: "https://evil.invalid/" },
              { f: "Example.S01E02.en.srt", url: "http://file0.assrt.net/onthefly/8/-/1/example.srt" }
            ]
          }
        ]
      }
    });
  });
  const hits = await p.search(c, ep);
  expect(hits).toHaveLength(1);
  expect(await p.download(c, hits[0].path)).toEqual(buffer(srt));
}, 15000);
it("rejects untrusted ASSRT file hosts even with a valid-looking API response", async () => {
  const { p, c } = mock("assrt");
  vi.spyOn(c, "json").mockResolvedValue({
    status: 0,
    sub: { subs: [{ id: 8, url: "https://file0.assrt.net.evil.invalid/download/8/sub.srt" }] }
  });
  await expect(p.download(c, "8|eng||single")).rejects.toMatchObject({ kind: "format" });
});
