import { episodeFits, releasePages, titleFits, TrackerError, type Attachment, type Provider } from "./model.js";
import { credit, html, imdbOf, link } from "./html.js";

export function releaseProvider(id: string, name: string, origin: string): Provider {
  return {
    id,
    name,
    origin,
    pages: true,
    fields: { cookie: "Authorized session cookie", agent: "Session User-Agent (optional)" },
    description: "Movies and individual episodes. Recognized attachment languages. Requires a matching release page for each title.",
    async connect(c) {
      const doc = html(await c.get("/rules"));
      if (doc.querySelector('form[action*="/auth/login"]')) throw new TrackerError("auth");
    },
    async search(c, q) {
      const found: Attachment[] = [];
      const key = q.type === "series" ? [q.imdbId, q.season, q.episode].join(":") : q.imdbId;
      const pages = releasePages(c.account.pages, origin).filter((p) => p.id === key);
      for (const page of pages.slice(0, 4)) {
        const doc = html(await c.get(page.path));
        const rows = doc.querySelectorAll("tr");
        const header = rows.find((row) => /^title$/i.test(row.children[0]?.text.trim() ?? ""));
        const release = (header?.children[1] ?? doc.querySelector("h1"))?.text.trim();
        const imdb = imdbOf(doc);
        if (!release || !titleFits(release, q, imdb) || !episodeFits(release, q, q.type === "series")) continue;
        for (const row of rows) {
          const cells = row.children;
          if (!cells[0] || cells[0].tagName !== "TD" || cells.length < 2 || row.querySelector("table")) continue;
          const path = row
            .querySelectorAll("a[href]")
            .map((a) => link(a, origin))
            .find((p) => /^\/subtitles\/\d+\/download$/.test(p));
          if (!path) continue;
          const note = cells[1].text.trim();
          if (/\b(rar|7z|idx|sup)\b/i.test(note + " " + (cells.length >= 8 ? cells[2].text : "")) || !episodeFits(note, q)) continue;
          found.push({
            path,
            language: cells[0].text.trim(),
            release,
            filename: note,
            credit: credit(note),
            downloads: cells.length >= 8 ? Number(cells[4].text) || 0 : undefined
          });
        }
      }
      return found;
    },
    download: (c, path) => c.get(path, { file: true })
  };
}
