import { afterEach, expect, it, vi } from "vitest";
import { crc32 } from "node:zlib";
import { Client, exchange } from "../src/trackers/client.js";
import { parseAccount, providers } from "../src/trackers/accounts.js";
import { attachmentFile } from "../src/trackers/files.js";
import { type Provider, type Query } from "../src/trackers/model.js";
import { planetdp } from "../src/trackers/planetdp.js";
import { subdivx } from "../src/trackers/subdivx.js";
import { subsynchro } from "../src/trackers/subsynchro.js";
import { titrari } from "../src/trackers/titrari.js";

const movie: Query = {
  id: "tt1234567",
  imdbId: "tt1234567",
  year: 1971,
  titles: ["Glass"],
  type: "movie",
  wanted: ["french", "english", "romanian", "turkish", "spanish (la)"]
};
const ep: Query = { ...movie, type: "series", season: 2, episode: 5 };
const key = "synthetic-key";
const account = (p: Provider) => parseAccount(p, { enabled: true, permission: true, token: key });
const from = (p: Provider) => new Client(account(p), p, AbortSignal.timeout(10000));
const buf = (s: string) => Buffer.from(s);
afterEach(() => vi.restoreAllMocks());

it("registers separate opt-in sources and avoids unrelated language searches", () => {
  for (const p of [titrari, subsynchro, planetdp, subdivx]) {
    expect(providers).toContain(p);
    expect(() => parseAccount(p, { token: key, enabled: true })).toThrow(/authorization/);
    expect(parseAccount(p, { token: key }).enabled).toBe(false);
  }
  expect(() => parseAccount(subdivx, {})).toThrow(/SubX/);
  expect(subdivx.accepts!("movie", ["french"])).toBe(false);
  expect(titrari.accepts!("movie", ["english"])).toBe(true);
  expect(subsynchro.accepts!("series", ["french"])).toBe(false);
});

const home = buf('<a href="index.php?page=cautamainaltaparte&z7=&z8=1">Search</a>');
function tr(title: string, id = "1234567", note = "") {
  return (
    '<tr><td rowspan=4 class=row1><img src="flags/1.gif"><h1><a href="index.php?page=cautamainaltaparte&z5=' +
    id +
    '">' +
    title +
    '</a></h1><a href="get.php?id=71">File</a><a href="index.php?page=cautaretraducator&z2=C">C</a>Descarcari: 13</td><td class=comment width=100%>' +
    note +
    "</td></tr>"
  );
}
it("Titrari requires the right IMDb, year and language and retains translator credit", async () => {
  const c = from(titrari);
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(home)
    .mockResolvedValueOnce(buf(tr("Glass (1971)") + tr("Glass (1985)") + tr("Glass (1971)", "1231231")))
    .mockResolvedValueOnce(buf(tr("Glass (1971)")))
    .mockResolvedValue(buf("data"));
  const files = await titrari.search(c, movie);
  expect(files).toEqual([expect.objectContaining({ language: "romanian", credit: "C", downloads: 13, path: "/get.php?id=71" })]);
  expect(get.mock.calls[1][0]).toContain("z5=1234567");
  await titrari.download(c, files[0].path);
  expect(get).toHaveBeenLastCalledWith("/get.php?id=71", { file: true, referer: "/index.php?page=cautamainaltaparte&z10=71" });
});

it("Titrari distinguishes episodes from packs, wrong seasons and wrong episodes", async () => {
  const c = from(titrari);
  const series = "Glass - Sezonul 2 (1971)";
  vi.spyOn(c, "get")
    .mockResolvedValueOnce(home)
    .mockResolvedValue(
      buf(
        tr(series, undefined, "Episoadele 1-7") +
          tr(series, undefined, "Episodul 05") +
          tr(series, undefined, "Episodul 06") +
          tr("Glass - Sezonul 1 (1971)") +
          tr(series, undefined, "Episoadele 6-7")
      )
    );
  expect((await titrari.search(c, ep)).map((f) => f.pack)).toEqual([true, false]);
});

const dl = "/telecharger-le-fichier-7-glass-srt.html";
const film =
  '<div id="description"><h1><strong>Le verre</strong> (Glass) <a href="1971.html">1971</a></h1></div><table><tr id="release_6" class="ligne fichier_0"><td class="col3"><a href="1971/glass/x.html" title="none">none</a></td></tr><tr id="release_7" class="ligne fichier_1"><td><a>grp</<a></li><td class="col3"><a href="1971/glass/g.html" title="Glass.1971.G">Release</a></td></tr></table>';
it("SubSynchro selects the matching French film and keeps only attached files", async () => {
  const c = from(subsynchro);
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf('<li class="col2" title="Glass"><h2><a href="1971/123-glass.html">Le verre</a></h2></li>'))
    .mockResolvedValueOnce(buf(film))
    .mockResolvedValueOnce(
      buf('<article id="fichier_7"><h4><a>Glass.sdh.srt</a></h4><a class="telecharger" href="' + dl + '">Download</a></article>')
    );
  expect(await subsynchro.search(c, movie)).toEqual([
    expect.objectContaining({ language: "fr", sdh: true, path: dl, release: "Glass.1971.G" })
  ]);
  expect(get.mock.calls.map((c) => c[0])).toEqual(["/tous-les-films.html", "/1971/123-glass.html", "/1971/glass/g.html"]);
  get.mockResolvedValueOnce(buf(film.replace("1971.html", "1970.html")));
  expect(await subsynchro.search(c, movie)).toEqual([]);
});

function reply(data: string, status = 200, location?: string, cookies: string[] = []) {
  return { data: buf(data), status, location, cookies };
}
it("allows only one same-origin SubSynchro ZIP redirect", async () => {
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply("", 302, "include/dl/test.zip"))
    .mockResolvedValueOnce(reply("ok"))
    .mockResolvedValueOnce(reply("", 302, "https://other.invalid/include/dl/x.zip"))
    .mockResolvedValueOnce(reply("", 302, "/admin"));
  const c = new Client(account(subsynchro), subsynchro, AbortSignal.timeout(8000), send);
  expect((await subsynchro.download(c, dl)).toString()).toBe("ok");
  expect(send.mock.calls[1][0].pathname).toBe("/include/dl/test.zip");
  await expect(subsynchro.download(c, dl)).rejects.toMatchObject({ kind: "blocked" });
  await expect(subsynchro.download(c, dl)).rejects.toMatchObject({ kind: "blocked" });
  expect(send).toHaveBeenCalledTimes(4);
});

const uuid = "550e8400-e29b-41d4-a716-446655440000";
const item = {
  id: uuid,
  video_type: "episode",
  imdb_id: ep.imdbId,
  season: 2,
  episode: 5,
  title: "Glass",
  description: "Español latino",
  download_url: "https://other.invalid/file"
};
it("SubX restricts Spanish variants, episode IDs and bearer credentials to the API", async () => {
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(
      reply(
        JSON.stringify({
          items: [
            item,
            { ...item, imdb_id: "tt9999999" },
            { ...item, episode: 7 },
            { ...item, id: "../bad" },
            { ...item, description: "Castellano" }
          ]
        })
      )
    )
    .mockResolvedValueOnce(reply("file"));
  const c = new Client(account(subdivx), subdivx, AbortSignal.timeout(8000), send);
  const files = await subdivx.search(c, ep);
  expect(files).toEqual([expect.objectContaining({ language: "spanish (la)", path: "/api/subtitles/" + uuid + "/download" })]);
  await subdivx.download(c, files[0].path);
  for (const [url, headers] of send.mock.calls) {
    expect(url.origin).toBe(subdivx.origin);
    expect(url.href).not.toContain(key);
    expect(headers.Authorization).toBe("Bearer " + key);
  }
  expect(JSON.stringify(files)).not.toContain(key);
});
it("SubX rejects invalid keys and unexpected response formats", async () => {
  const c = from(subdivx);
  vi.spyOn(c, "get").mockResolvedValueOnce(buf('{"message":"oops"}'));
  await expect(subdivx.connect(c)).rejects.toMatchObject({ kind: "format" });
  const send = vi.fn<typeof exchange>().mockResolvedValue(reply("", 401));
  await expect(subdivx.connect(new Client(account(subdivx), subdivx, AbortSignal.timeout(8000), send))).rejects.toMatchObject({
    kind: "auth"
  });
});

function planet(code: string) {
  return (
    '<tr class="row1"><td class="t-content-one"><a>Glass</a><span>' +
    code +
    '</span><span itemprop="subtitleLanguage">Türkçe</span></td><td class="t-content5">Ada</td><td><a href="/subtitle/glass" class="download-btn">File</a></td></tr><tr class="row2"><td>Sürüm: Glass.WEB</td></tr>'
  );
}
it("PlanetDP handles Turkish episode labels, same-session download forms and offsite links", async () => {
  const listing =
    '<table id="subtable"><tbody>' +
    planet("S:2-B:05") +
    planet("S:2-B:06") +
    planet("S:2-B:05").replace("/subtitle/glass", "https://other.invalid/") +
    "</tbody></table>";
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply(listing))
    .mockResolvedValueOnce(
      reply('<input name="_token" value="csrf"><a class="download_btn_enable" rel-id="77" rel-tag="ticket">file</a>', 200, undefined, [
        "session=synthetic; Secure"
      ])
    )
    .mockResolvedValueOnce(reply("ok"));
  const c = new Client(account(planetdp), planetdp, AbortSignal.timeout(8000), send);
  const files = await planetdp.search(c, ep);
  expect(files).toEqual([expect.objectContaining({ language: "turkish", credit: "Ada", path: "/subtitle/glass" })]);
  await planetdp.download(c, files[0].path);
  expect(send.mock.calls[2][1].Cookie).toBe("session=synthetic");
  expect(send.mock.calls[2][2]).toContain("subtitle_id=77&uniquekey=ticket");
  expect(JSON.stringify(files)).not.toContain("ticket");
});
it("PlanetDP stops on interactive challenges", async () => {
  const send = vi.fn<typeof exchange>().mockResolvedValue(reply("<title>Just a moment...</title>", 403));
  await expect(planetdp.connect(new Client(account(planetdp), planetdp, AbortSignal.timeout(8000), send))).rejects.toMatchObject({
    kind: "blocked"
  });
  expect(send).toHaveBeenCalledTimes(1);
});

function cards(...entries: [string, string, string?][]) {
  return buf(
    entries
      .map(
        ([slug, name, imdb]) =>
          '<div class="movie"><a class="movie__title" href="/title/' +
          slug +
          '">' +
          name +
          "</a>" +
          (imdb ? '<a href="https://imdb.com/title/' + imdb + '/">IMDb</a>' : "") +
          "</div>"
      )
      .join("")
  );
}
const listing = buf('<table id="subtable">' + planet("") + "</table>");

it("PlanetDP follows one unambiguous original title and year and verifies the detail page", async () => {
  const c = from(planetdp);
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf("<p>Sonuç bulunamadı</p>"))
    .mockResolvedValueOnce(cards(["remake", "Glass (2019)"], ["wrong", "Glass (1971)", "tt7654321"]))
    .mockResolvedValueOnce(cards(["cam-dp61", "Cam (1971)"]))
    .mockResolvedValueOnce(listing);
  const q = { ...movie, titles: ["Glass", "Cam", "Unused"] };
  expect(await planetdp.search(c, q)).toEqual([expect.objectContaining({ release: "Glass Glass.WEB" })]);
  expect(get.mock.calls.map(([url]) => url)).toEqual([
    "/movie/search/?title=tt1234567",
    "/movie/search?title=Glass&year_date=1971&is_serial=0",
    "/movie/search?title=Cam&year_date=1971&is_serial=0",
    "/title/cam-dp61"
  ]);
  get.mockResolvedValueOnce(cards(["a", "Glass (1971)"], ["b", "Glass (1971)"]));
  expect(await planetdp.search(c, q)).toEqual([]);
  get
    .mockResolvedValueOnce(cards(["a", "Glass (1971)"], ["b", "Cam (1971)", movie.imdbId]))
    .mockResolvedValueOnce(buf('<a href="https://imdb.com/title/tt7777777/">IMDb</a>' + listing));
  expect(await planetdp.search(c, q)).toEqual([]);
  expect(get.mock.calls.at(-1)?.[0]).toBe("/title/b");
});

it("PlanetDP pairs separate language, episode and note rows by ID and rejects ambiguous episodes", async () => {
  const c = from(planetdp);
  const main = (id: number) =>
    '<tr class="rowinfo" id="row_id' +
    id +
    '"><td><a href="subtitle/glass-sub' +
    id +
    '" title="Glass">Glass</a></td><td><img src="/flags/en.png"></td><td></td><td></td><td><a>Zoë</a></td></tr>';
  const labels = ["05", "06", "Paket", "01,05,12", "04~07", "06-10", "05/07", "05x", "05 S:3-B:05"];
  const doc =
    '<table id="subtable">' +
    labels.map((_, i) => main(i + 1)).join("") +
    labels.map((label, i) => '<tr id="row_id_alt' + (i + 1) + '"><td><span>S:2-B:' + label + "</span></td></tr>").join("") +
    '<tr id="row_id_note2"><td>Sürüm: Wrong</td></tr><tr id="row_id_note1"><td><b>Sürüm / Notlar</b> : Glass.WEB.SDH - Not: other</td></tr></table>';
  vi.spyOn(c, "get").mockResolvedValue(buf(doc));
  const results = await planetdp.search(c, ep);
  expect(results.map((f) => [f.path, f.pack])).toEqual([
    ["/subtitle/glass-sub1", false],
    ["/subtitle/glass-sub3", true],
    ["/subtitle/glass-sub4", true],
    ["/subtitle/glass-sub5", true]
  ]);
  expect(results[0]).toMatchObject({ language: "english", credit: "Zoë", release: "Glass Glass.WEB.SDH" });
  expect(await planetdp.search(c, movie)).toEqual([]);
  expect(await planetdp.search(c, { ...ep, season: 3 })).toEqual([]);
});

it("PlanetDP requires a parseable subtitle listing for its health check and stops on challenges", async () => {
  const c = from(planetdp);
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf('<title>PlanetDP</title><form id="srcform"></form>'))
    .mockResolvedValueOnce(listing)
    .mockResolvedValueOnce(buf('<form class="h-captcha"></form>'))
    .mockResolvedValueOnce(buf("Your request was blocked."));
  await expect(planetdp.connect(c)).rejects.toMatchObject({ kind: "format" });
  await expect(planetdp.connect(c)).resolves.toBeUndefined();
  expect(get.mock.calls[0][0]).toBe("/movie/search/?title=tt0120737");
  await expect(planetdp.search(c, movie)).rejects.toMatchObject({ kind: "blocked" });
  await expect(planetdp.search(c, movie)).rejects.toMatchObject({ kind: "blocked" });
  expect(get).toHaveBeenCalledTimes(4);
});

it("PlanetDP keeps the session from a title redirect and uses only the download form token", async () => {
  const send = vi
    .fn<typeof exchange>()
    .mockResolvedValueOnce(reply("", 302, "/title/glass-dp7", ["sid=first; Secure"]))
    .mockResolvedValueOnce(reply(listing.toString()))
    .mockResolvedValueOnce(
      reply(
        '<input name="_token" value="login"><form id="dlform" action="/subtitle/download"><input name="_token" value="right"></form><a rel-id="77" rel-tag="ticket">file</a>'
      )
    )
    .mockResolvedValueOnce(reply("ok"));
  const c = new Client(account(planetdp), planetdp, AbortSignal.timeout(8000), send);
  const [file] = await planetdp.search(c, movie);
  await planetdp.download(c, file.path);
  expect(send.mock.calls[1][1].Cookie).toBe("sid=first");
  expect(send.mock.calls[3][1].Cookie).toBe("sid=first");
  expect(send.mock.calls[3][2]).toContain("_token=right");
  expect(send.mock.calls[3][1].Referer).toBe(planetdp.origin + file.path);
});

it("PlanetDP rejects mismatched subtitle IDs, offsite forms and HTML pretending to be files", async () => {
  const c = from(planetdp);
  const form = '<form id="dlform"><input name="_token" value="tok"></form><a class="download_btn_enable" rel-id="77" rel-tag="ticket"></a>';
  const get = vi
    .spyOn(c, "get")
    .mockResolvedValueOnce(buf(form))
    .mockResolvedValueOnce(buf(form.replace('id="dlform"', 'id="dlform" action="https://other.invalid/"')))
    .mockResolvedValueOnce(buf(form))
    .mockResolvedValueOnce(buf("<html>challenge</html>"));
  for (const id of [78, 77, 77]) await expect(planetdp.download(c, "/subtitle/glass-sub" + id)).rejects.toMatchObject({ kind: "blocked" });
  expect(get).toHaveBeenCalledTimes(4);
});

// Minimal stored RAR4 member, generated entirely from synthetic text.
function rar(name: string, size?: number) {
  const payload = buf("1\n00:00:01,001 --> 00:00:03,003\nGlass.\n");
  function header(type: number, flags: number, n: number) {
    const b = Buffer.alloc(n);
    b[2] = type;
    b.writeUInt16LE(flags, 3);
    b.writeUInt16LE(n, 5);
    return b;
  }
  function seal(b: Buffer) {
    b.writeUInt16LE(crc32(b.subarray(2)) & 65535, 0);
    return b;
  }
  const member = header(0x74, 0x8000, 32 + name.length);
  member.writeUInt32LE(payload.length, 7);
  member.writeUInt32LE(size ?? payload.length, 11);
  member[15] = 3;
  member.writeUInt32LE(crc32(payload), 16);
  member[24] = 20;
  member[25] = 0x30;
  member.writeUInt16LE(name.length, 26);
  member.writeUInt32LE(0o100644, 28);
  member.write(name, 32);
  return Buffer.concat([
    Buffer.from("526172211a0700", "hex"),
    seal(header(0x73, 0, 13)),
    seal(member),
    payload,
    seal(header(0x7b, 0x4000, 7))
  ]);
}
it("extracts RAR in a bounded worker and rejects unsafe paths, oversized members and wrong episodes", async () => {
  const read = (name: string, size?: number) =>
    attachmentFile(rar(name, size), { language: "english", season: 2, episode: 5, pack: true, path: "/test" }, AbortSignal.timeout(7000));
  expect((await read("Glass.S02E05.en.srt")).text).toContain("Glass.");
  await expect(read("../Glass.S02E05.srt")).rejects.toMatchObject({ kind: "format" });
  await expect(read("Glass.S02E06.srt")).rejects.toMatchObject({ kind: "format" });
  await expect(read("Glass.S02E05.srt", 9000000)).rejects.toMatchObject({ kind: "format" });
});
