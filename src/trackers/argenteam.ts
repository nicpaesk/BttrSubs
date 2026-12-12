import { episodeFits, TrackerError, words, type Provider, type Attachment } from "./model.js";
import { html, link } from "./html.js";

const origin = "https://arar.net.ar";
const zip = /^\/subs\/[\w-]+\/[^/?#]+-aRGENTeaM-\d+\.zip$/i;
export const argenteam: Provider = {
  id: "argenteam",
  name: "Archivo Argenteam",
  origin,
  fields: {},
  description: "Spanish community archive, through 2023. Movies and episodes with unambiguous title, year and episode labels.",
  accepts: (_, wanted) => wanted.includes("spanish"),
  async connect(c) {
    if (!html(await c.get("/")).querySelector("form input[name=query]")) throw new TrackerError("format");
  },
  async search(c, q) {
    if (!q.year || !q.titles.length) throw new TrackerError("identity");
    if (q.year > 2023) return [];
    const out: Attachment[] = [];
    const names = new Set(q.titles.map(words));
    for (const query of q.titles.filter((t) => t.length >= 2).slice(0, 3)) {
      const page = html(await c.get("/index.php", { form: { query, Submit: "Buscar" } }));
      if (!page.querySelector("table")) throw new TrackerError("format");
      for (const a of page.querySelectorAll("td a[href]")) {
        const path = link(a, origin);
        const release = a.text.trim();
        const m = release.match(/^(.+?)\s*\(((?:19|20)\d{2})\)(.*)$/);
        if (!zip.test(path) || !m || Number(m[2]) !== q.year || !names.has(words(m[1]))) continue;
        if (q.type === "series" ? !episodeFits(m[3], q, true) : !!m[3].trim()) continue;
        out.push({ path, language: "spanish", release, filename: "", community: true });
      }
      if (out.length) break;
    }
    return out;
  },
  download(c, path) {
    if (!zip.test(path) || /%(?:2e|2f|5c|00)/i.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
