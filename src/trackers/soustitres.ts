import { TrackerError, words, type Attachment, type Provider } from "./model.js";
import { html, link } from "./html.js";

const origin = "https://www.sous-titres.eu";
const archive = /^\/(?:films|series)\/download\/[\w-]+\/[^/?#]+\.(?:zip|rar)$/i;
export const soustitres: Provider = {
  id: "soustitres",
  name: "Sous-Titres.eu",
  origin,
  fields: {},
  description: "French and English. Films by title and year, episodes by unique series title and episode. Includes season archives.",
  accepts: (_, wanted) => wanted.some((l) => ["english", "french"].includes(l)),
  async connect(c) {
    if (!html(await c.get("/")).querySelector('a[href="films.html"]')) throw new TrackerError("format");
  },
  async search(c, q) {
    const series = q.type === "series";
    if (!q.titles.length || (!series && !q.year)) throw new TrackerError("identity");
    const names = new Set(q.titles.map((t) => words(series ? t : t + " " + q.year)));
    for (const title of q.titles.slice(0, 3)) {
      const page = html(await c.get("/search.html?q=" + encodeURIComponent(title)));
      const paths = new Set<string>();
      for (const a of page.querySelectorAll(series ? "li.serie h3 a" : "li.film h3 a")) {
        const path = link(a, origin);
        if ((series ? /^\/series\/[\w-]+\.html$/ : /^\/films\/[\w-]+\.html$/).test(path) && names.has(words(a.text))) paths.add(path);
      }
      if (!paths.size) continue;
      if (paths.size !== 1) return [];
      const detail = [...paths][0];
      const doc = html(await c.get(detail));
      if (!names.has(words(doc.querySelector(series ? "#serieTitle .float" : "#filmTitle .float")?.text ?? ""))) return [];
      const out: Attachment[] = [];
      for (const a of doc.querySelectorAll("a.subList")) {
        const path = link(a, origin + detail);
        if (!archive.test(path)) continue;
        const label = a.querySelector(".episodenum")?.text.trim() ?? "";
        const pack = series && /^S\d+$/i.test(label) && Number(label.slice(1)) === q.season;
        if (series && !pack) {
          const m = label.match(/^(\d+)[x×](\d+)$/i);
          if (!m || Number(m[1]) !== q.season || Number(m[2]) !== q.episode) continue;
        }
        const filename = a.querySelector(".filenameSerie, .filenameFilm")?.text.trim() ?? "";
        for (const img of a.querySelectorAll(".lang img")) {
          const code = img.getAttribute("alt");
          const language = code === "en" ? "english" : code === "fr" ? "french" : undefined;
          if (language && q.wanted.includes(language)) out.push({ path, language, filename, release: label, pack });
        }
      }
      return out;
    }
    return [];
  },
  download(c, path) {
    if (!archive.test(path) || /%(?:2f|5c|00)/i.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
