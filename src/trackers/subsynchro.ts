import type { Client } from "./client.js";
import { html, link, imdbOf, credit } from "./html.js";
import { TrackerError, words, type Attachment, type Provider, type Query } from "./model.js";

const moviePath = /^\/\d{4}\/\d+-[\w.-]+\.html$/;
const releasePath = /^\/\d{4}\/[\w.-]+\/[\w.-]+\.html$/;
const downloadPath = /^\/telecharger-le-fichier-(\d+)-[\w.-]+\.html$/;

// Some group cells on the live site close with broken tags. Repair those cells
// before parsing so the DOM parser does not discard the entire release row.
const parseFilm = (data: Buffer) => html(Buffer.from(data.toString().replaceAll("</<a></li>", "</a></td>")));

async function film(c: Client, q: Query) {
  const titles = new Set(q.titles.map(words));
  for (const title of q.titles.slice(0, 2)) {
    let doc = parseFilm(await c.get("/tous-les-films.html", { form: { q: title }, redirectPath: moviePath }));
    if (!doc.querySelector("#description h1")) {
      const paths = new Set<string>();
      for (const li of doc.querySelectorAll("li.col2")) {
        const a = li.querySelector("h2 a");
        const path = link(a, c.account.origin);
        if (!moviePath.test(path) || !path.startsWith("/" + q.year + "/")) continue;
        if ([a?.text, li.getAttribute("title")].some((t) => t && titles.has(words(t)))) paths.add(path);
      }
      if (paths.size !== 1) continue;
      doc = parseFilm(await c.get([...paths][0]));
    }
    const header = doc.querySelector("#description h1");
    if (!header || !header.querySelector('a[href="' + q.year + '.html"]')) continue;
    const imdb = imdbOf(doc.querySelector("#description")!);
    const names = [header.querySelector("strong")?.text, header.text.match(/\(([^()]+)\)/)?.[1]];
    if (imdb ? imdb === q.imdbId : names.some((n) => n && titles.has(words(n)))) return doc;
  }
}

export const subsynchro: Provider = {
  id: "subsynchro",
  name: "SubSynchro",
  origin: "https://www.subsynchro.com",
  fields: {},
  description: "French movie subtitles. Matches title, year and release. Only releases with downloadable files are listed.",
  accepts: (type, wanted) => type === "movie" && wanted.includes("french"),
  async connect(c) {
    if (!html(await c.get("/")).querySelector('form[action="tous-les-films.html"]')) throw new TrackerError("format");
  },
  async search(c, q) {
    if (q.type !== "movie" || !q.wanted.includes("french")) return [];
    if (!q.year || !q.titles.length) throw new TrackerError("identity");
    const page = await film(c, q);
    if (!page) return [];
    const releases = new Map<string, string>();
    for (const row of page.querySelectorAll('tr[id^="release_"]')) {
      if (!/\bfichier_[1-9]\d*\b/.test(row.classNames)) continue;
      const a = row.querySelector("td.col3 a[title]");
      const release = a?.getAttribute("title");
      const path = link(a, c.account.origin);
      if (release && releasePath.test(path) && path.startsWith("/" + q.year + "/")) releases.set(path, release);
    }
    const files: Attachment[] = [];
    const video = words(q.filename ?? "");
    const score = (r: string) =>
      video.startsWith(words(r) + " ")
        ? 1000
        : words(r)
            .split(" ")
            .filter((w) => video.split(" ").includes(w)).length;
    for (const [path, release] of [...releases].sort((a, b) => score(b[1]) - score(a[1])).slice(0, 5)) {
      // Parse each attachment separately. Broken outer markup on older
      // releases can cause an HTML parser to drop otherwise intact articles.
      const detail = (await c.get(path)).toString();
      const articles = detail.split(/(?=<article\s+id=["']fichier_)/i).slice(0, 51);
      for (const part of articles) {
        if (!/^<article/i.test(part)) continue;
        const row = html(Buffer.from(part.split("</article>", 1)[0] + "</article>")).querySelector("article");
        if (!row) continue;
        const filename = row.querySelector("h4 a")?.text.trim();
        const download = link(row.querySelector("a.telecharger"), c.account.origin);
        const id = download.match(downloadPath)?.[1];
        if (!id || row.id !== "fichier_" + id || !filename || !/\.(srt|vtt|ssa|ass|sub)$/i.test(filename)) continue;
        files.push({
          path: download,
          language: "fr",
          release,
          filename,
          credit: credit(row.text),
          sdh: /malentendant|\bSDH\b/i.test(filename),
          forced: /forc[ée]s?\b/i.test(filename)
        });
      }
    }
    return files;
  },
  async download(c, path) {
    if (!downloadPath.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true, redirectPath: /^\/include\/dl\/[\w.-]+\.zip$/i });
  }
};
