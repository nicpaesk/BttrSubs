import { html } from "./html.js";
import { episodeFits, TrackerError, type Attachment, type Provider, type Query } from "./model.js";
import { extractEpisodeMarkers } from "../matching.js";

const languages = new Map([
  ["romanian", "1"],
  ["english", "2"]
]);

function searchPage(home: Buffer) {
  const page = home.toString().match(/href=["']?(?:https:\/\/www\.titrari\.ro\/)?index\.php\?page=(\w+)&(?:amp;)?z7=/i)?.[1];
  if (!page) throw new TrackerError("format");
  return page;
}

function episodeInfo(title: string, note: string, q: Query) {
  const season = title.match(/\bSezonul\s+(\d+)/i);
  if (q.type === "movie") return !season && !/\bSezoanele\b/i.test(title) && episodeFits(note, q) ? { pack: false } : undefined;
  if (!season || Number(season[1]) !== q.season) return;
  const range = note.match(/\b(?:episoadele|episodes?)\s+(\d+)\s*[-–]\s*(\d+)/i);
  if (range) return q.episode! >= +range[1] && q.episode! <= +range[2] ? { pack: true } : undefined;
  if (extractEpisodeMarkers(note).length) return episodeFits(note, q, true) ? { pack: false } : undefined;
  const episode = note.match(/\b(?:episodul|episode|ep\.?)\s*(\d+)\b/i);
  if (episode) return Number(episode[1]) === q.episode ? { pack: false } : undefined;
  // Ambiguous season rows must prove the episode in the archive itself.
  return { pack: true };
}

export const titrari: Provider = {
  id: "titrari",
  name: "Titrari",
  origin: "https://www.titrari.ro",
  fields: {},
  description: "Romanian and English. Movies and series by IMDb. Season archives require an exact episode file.",
  accepts: (_, wanted) => wanted.some((l) => languages.has(l)),
  async connect(c) {
    searchPage(await c.get("/"));
  },
  async search(c, q) {
    const wanted = [...languages].filter(([lang]) => q.wanted.includes(lang));
    if (!wanted.length) return [];
    const page = searchPage(await c.get("/"));
    const out: Attachment[] = [];
    for (const [language, z8] of wanted) {
      const params = new URLSearchParams({
        page,
        z7: "",
        z2: "",
        z5: q.imdbId.slice(2),
        z3: "-1",
        z4: "-1",
        z8,
        z9: "All",
        z11: q.type === "movie" ? "1" : "2",
        z6: "0"
      });
      const listing = await c.get("/index.php?" + params);
      // The site's legacy HTML uses four unbalanced table rows per subtitle.
      const blocks = listing.toString().split(/<tr>\s*<td\s+rowspan=["']?4["']?\s+class=["']?row1\b/i);
      for (const part of blocks.slice(1, 101)) {
        const block = part.split('<tr><td class="row1, test"', 1)[0];
        const id = block.match(/\bhref\s*=\s*["']?get\.php\?id=(\d{1,15})(?=["'\s>])/i)?.[1];
        if (!id || !block.includes("flags/" + z8 + ".gif")) continue;
        const row = html(Buffer.from("<table><tr><td " + block + "</table>"));
        const heading = row.querySelector("h1 a");
        const imdb = heading?.getAttribute("href")?.match(/[?&]z5=(\d+)\b/)?.[1];
        const title = heading?.text.trim();
        if (!title || "tt" + imdb !== q.imdbId) continue;
        const year = title.match(/\((\d{4})\)/)?.[1];
        if (q.type === "movie" && year && q.year && +year !== q.year) continue;
        const note = row.querySelector('td.comment[width="100%"]')?.text.trim() ?? "";
        const info = episodeInfo(title, note, q);
        if (!info) continue;
        const credit = row.querySelector('a[href*="page=cautaretraducator"]')?.text.trim().slice(0, 100);
        out.push({
          path: "/get.php?id=" + id,
          language,
          release: [title, note].filter(Boolean).join(" ").slice(0, 490),
          filename: "",
          credit,
          downloads: Number(row.text.match(/Descarcari:\s*(\d+)/i)?.[1]) || undefined,
          ...info
        });
      }
    }
    return out;
  },
  download(c, path) {
    const id = path.match(/^\/get\.php\?id=(\d+)$/)?.[1];
    if (!id) throw new TrackerError("format");
    return c.get(path, { file: true, referer: "/index.php?page=cautamainaltaparte&z10=" + id });
  }
};
