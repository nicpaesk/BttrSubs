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
