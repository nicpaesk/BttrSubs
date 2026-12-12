import { languageOf, TrackerError, words, type Attachment, type Provider } from "./model.js";
import { html, link } from "./html.js";
import { cacheGet, cachePut } from "./storage.js";
import type { Client } from "./client.js";

const origin = "https://www.moviesubtitles.org";
const flags = new Map([
  ["br", "pt-br"],
  ["gr", "el"],
  ["ua", "uk"]
]);
const article = /^(the |an? |l['’]|la |le |les )/i;
function aliases(label: string) {
  const parts = label.match(/^(.+?)\s+\(([^()]+)\)$/);
  return [label, ...(parts ? parts.slice(1) : [])].flatMap((t) => [
    words(t),
    words(t.replace(/^(.+), (The|A|An|L'|Le|La|Les)$/i, "$2 $1"))
  ]);
}
type Film = { path: string; label: string; year: number };
async function directory(c: Client, letter: string, refresh = false) {
  const key = "movies-" + letter;
  const cached = cacheGet<Film[]>(c.account, key);
  if (!refresh && cached) return cached;
  const raw = (await c.get(letter === "A" ? "/movies.html" : "/movies-" + letter + ".html")).toString("utf8");
  const rows = raw.match(/<a href="movie-\d+\.html"[^>]*>[^\r\n]{1,2048}?<\/a>/gi) ?? [];
  if (!rows.length || rows.length > 10000) throw new TrackerError("format");
  const films: Film[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    for (const a of html(Buffer.from(rows.slice(i, i + 200).join(""))).querySelectorAll("a.ma")) {
      const label = a.querySelector(".mname")?.text.trim();
      const year = Number(a.querySelector(".myear")?.text);
      const path = link(a, origin);
      if (label && year && /^\/movie-\d+\.html$/.test(path)) films.push({ label, year, path });
    }
    await new Promise((resolve) => setImmediate(resolve));
    c.signal.throwIfAborted();
  }
  if (!films.length) throw new TrackerError("format");
  cachePut(c.account, key, films, 86400000);
  return films;
}
export const moviesubtitles: Provider = {
  id: "moviesubtitles",
  name: "MovieSubtitles.org",
  origin,
  fields: {},
  description: "Movies including English, French, Brazilian Portuguese and Spanish. Uses the public alphabetical index, title and year.",
  accepts: (type) => type === "movie",
  async connect(c) {
    await directory(c, "A", true);
  },
  async search(c, q) {
    if (q.type !== "movie") return [];
    if (!q.year || !q.titles.length) throw new TrackerError("identity");
    const names = new Set(q.titles.map(words));
    const letters = new Set(
      q.titles
        .flatMap((t) => [t.replace(article, ""), t])
        .map((t) => t.normalize("NFD")[0]?.toUpperCase())
        .filter((t) => /^[A-Z0-9]$/.test(t))
        .map((t) => (/\d/.test(t) ? "0" : t))
    );
    for (const letter of [...letters].slice(0, 3)) {
      const matches = (await directory(c, letter)).filter((f) => f.year === q.year && aliases(f.label).some((s) => names.has(s)));
      if (!matches.length) continue;
      if (matches.length !== 1) return [];
      const film = matches[0];
      const page = html(await c.get(film.path));
      if (words(page.querySelector("h2")?.text ?? "") !== words(film.label + " " + film.year)) return [];
      const files: Attachment[] = [];
      for (const a of page.querySelectorAll("a[href]")) {
        const id = link(a, origin).match(/^\/subtitle-(\d+)\.html$/)?.[1];
        const code = a.querySelector('img[src*="flags/"]')?.getAttribute("alt");
        const language = code && languageOf(flags.get(code) ?? code);
        if (!id || !language || !q.wanted.includes(language)) continue;
        const release = a.querySelector("b")?.text.trim() ?? "";
        files.push({ path: "/download-" + id + ".html", language, release, filename: "" });
      }
      return files;
    }
    return [];
  },
  download(c, path) {
    if (!/^\/download-\d+\.html$/.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true, redirectPath: /^\/files\/[\w%.,()!-]+\.zip$/i });
  }
};
