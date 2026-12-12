import { html, link } from "./html.js";
import { episodeFits, words, titleFits, TrackerError, type Provider, type Attachment } from "./model.js";
const origin = "https://legendei.net";
const post = /^\/[a-z\d][a-z\d-]+\/$/i;
export const legendei: Provider = {
  id: "legendei",
  name: "Legendei",
  origin,
  fields: {},
  description:
    "Brazilian Portuguese films and episodes. Requires a matching release title and year or an exact episode with a matching video filename.",
  accepts: (_, wanted) => wanted.includes("portuguese (br)"),
  async connect(c) {
    if (!html(await c.get("/")).querySelector('a[href*="legendei.net"]')) throw new TrackerError("format");
  },
  async search(c, q) {
    const out: Attachment[] = [];
    for (const title of q.titles.slice(0, 2)) {
      const page = html(await c.get("/?s=" + encodeURIComponent(title)));
      for (const a of page.querySelectorAll("a[href][title]")) {
        const path = link(a, origin);
        const parts = a.getAttribute("title")!.split(/\s*·\s*/);
        if (!post.test(path) || parts[1] !== "Português do Brasil" || !parts[2]) continue;
        const release = parts[2];
        if (q.type === "movie") {
          if (!/Filme/.test(parts[0]) || !titleFits(release, q) || !episodeFits(release, q)) continue;
        } else {
          if (!/Série/.test(parts[0]) || !episodeFits(release, q, true)) continue;
          const media = words(q.filename?.replace(/\.[^.]+$/, "") ?? "");
          if (!titleFits(release, q) && (!media || media !== words(release))) continue;
        }
        out.push({ path, language: "portuguese (br)", release, filename: "" });
      }
      if (out.length) break;
    }
    return out;
  },
  async download(c, path) {
    if (!post.test(path)) throw new TrackerError("format");
    const page = html(await c.get(path));
    const url = link(page.querySelector(".post-attachment a[href]"), origin + path);
    if (!url.startsWith(path + "?") || !/^\?download=\d+$/.test(url.slice(path.length))) throw new TrackerError("format");
    return c.get(url, {
      file: true,
      referer: path,
      redirectPath: /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[^/?#]+\.(?:srt|zip|rar|ass|vtt)$/i
    });
  }
};
