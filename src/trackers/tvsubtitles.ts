import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "./client.js";
import { cacheGet, cachePut } from "./storage.js";
import { html, link } from "./html.js";
import { episodeFits, languageOf, words, TrackerError, type Attachment, type Provider } from "./model.js";

const origin = "https://www.tvsubtitles.net";
const flags = new Map([
  ["br", "pt-br"],
  ["gr", "el"],
  ["ua", "uk"],
  ["cn", "zh"],
  ["cz", "cs"],
  ["jp", "ja"]
]);
type Show = { id: string; name: string; year: number };

async function directory(c: Client, refresh = false) {
  const cached = cacheGet<Show[]>(c.account, "tv-directory");
  if (cached && !refresh) return cached;
  // The alphabetic index exceeds the normal DOM tag budget. Parse bounded batches of complete rows.
  const rows = (await c.get("/tvshows.html")).toString("utf8").split(/<\/tr>/i);
  if (rows.length > 12000) throw new TrackerError("format");
  const shows: Show[] = [];
  for (let i = 0; i < rows.length; i += 400) {
    const batch = rows
      .slice(i, i + 400)
      .filter((row) => row.includes("tvshow-"))
      .join("</tr>");
    if (!batch) continue;
    const doc = html(Buffer.from(batch + "</tr>"));
    for (const a of doc.querySelectorAll("a[href]")) {
      const id = link(a, origin).match(/^\/tvshow-(\d+)-\d+\.html$/)?.[1];
      if (!id) continue;
      const dates = a.closest("tr")?.querySelectorAll("td")[5]?.text.trim();
      const year = dates?.match(/^(\d{4})(?:\s*[-–]|$)/)?.[1];
      if (year) shows.push({ id, name: words(a.text), year: Number(year) });
    }
  }
  if (!shows.length) throw new TrackerError("format");
  cachePut(c.account, "tv-directory", shows, 86400000);
  return shows;
}

export const tvsubtitles: Provider = {
  id: "tvsubtitles",
  name: "TVsubtitles",
  origin,
  fields: {},
  description:
    "TV episodes in multiple languages. Requires a unique series title and year. Test refreshes the public series directory. Downloads respect the site countdown.",
  accepts: (type) => type === "series",
  async connect(c) {
    await directory(c, true);
  },
  async search(c, q) {
    if (q.type !== "series" || !q.episode || !q.season) return [];
    if (!q.year || !q.titles.length) throw new TrackerError("identity");
    const names = new Set(q.titles.map(words));
    const shows = (await directory(c)).filter((s) => s.year === q.year && names.has(s.name));
    if (shows.length !== 1) return [];
    const show = shows[0];
    const marker = q.season + "x" + String(q.episode).padStart(2, "0");
    const season = html(await c.get("/tvshow-" + show.id + "-" + q.season + ".html"));
    if (words(season.querySelector("h2")?.text ?? "") !== show.name) return [];
    const paths = new Set<string>();
    for (const a of season.querySelectorAll("a[href]")) {
      const path = link(a, origin);
      const code = a.closest("tr")?.querySelector("td")?.text.trim();
      if (/^\/episode-\d+\.html$/.test(path) && code === marker) paths.add(path);
    }
    if (paths.size !== 1) return [];
    const doc = html(await c.get([...paths][0]));
    if (words(doc.querySelector("h2")?.text ?? "") !== show.name + " " + marker) return [];
    const files: Attachment[] = [];
    for (const a of doc.querySelectorAll("a[href]")) {
      const id = link(a, origin).match(/^\/subtitle-(\d+)\.html$/)?.[1];
      const label = a.querySelector("h5");
      const flag = label
        ?.querySelector("img")
        ?.getAttribute("src")
        ?.match(/\/flags\/(\w+)\.gif$/i)?.[1];
      if (!id || !label || !flag) continue;
      const language = languageOf(flags.get(flag) ?? flag);
      const release = label.text.trim();
      if (language && q.wanted.includes(language) && episodeFits(release, q, true))
        files.push({ path: "/download-" + id + ".html", language, release, filename: "" });
    }
    return files;
  },
  async download(c, path) {
    const id = path.match(/^\/download-(\d+)\.html$/)?.[1];
    if (!id) throw new TrackerError("format");
    const detail = "/subtitle-" + id + ".html";
    // The live detail page leaves its anchor unclosed. Only accept this exact local download link.
    const markup = (await c.get(detail)).toString("utf8");
    const links = [...markup.matchAll(/<a\s+href=["']\/?(download-\d+\.html)["']/gi)];
    if (/captcha|challenge-form/i.test(markup) || !links.some((m) => "/" + m[1] === path)) throw new TrackerError("blocked");
    const page = (await c.get(path, { referer: detail })).toString("utf8");
    // Parse the site's literal ZIP link and countdown. Never execute remote JavaScript.
    const seconds = Number(page.match(/\bvar\s+timerFIG\s*=\s*(\d+)\s*;/)?.[1]);
    if (
      !seconds ||
      !/document\.location\s*=\s*s1\s*\+\s*s2\s*\+\s*s3\s*\+\s*s4\s*;/.test(page) ||
      !/setInterval\(\s*["']startTimer\(\)["']\s*,\s*1000\s*\)/.test(page) ||
      /captcha|challenge-form/i.test(page)
    )
      throw new TrackerError("blocked");
    const parts = [...page.matchAll(/\bvar\s+s([1-4])\s*=\s*'([^'\r\n]*)'\s*;/g)];
    if (parts.length !== 4 || parts.some((p, i) => Number(p[1]) !== i + 1)) throw new TrackerError("format");
    const zip = parts.map((p) => p[2]).join("");
    if (!/^files\/[\p{L}\d _.,()[\]!-]{1,250}\.zip$/iu.test(zip)) throw new TrackerError("format");
    if (seconds > 10) throw new TrackerError("limited");
    await sleep(seconds * 1000, undefined, { signal: c.signal });
    return c.get("/" + zip, { file: true, referer: path });
  }
};
