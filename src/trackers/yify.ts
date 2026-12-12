import { html, imdbOf, link, credit } from "./html.js";
import { type Provider, type Attachment, TrackerError } from "./model.js";

export const yify: Provider = {
  id: "yify",
  name: "YIFY Subtitles",
  origin: "https://yifysubtitles.ch",
  fields: {},
  description:
    "Public movie subtitle community. Recognized language names and SDH. No account. Some networks can read listings but are denied ZIP access.",
  async connect(c) {
    html(await c.get("/"));
  },
  async search(c, q) {
    if (q.type !== "movie") return [];
    let page;
    try {
      page = html(await c.get("/movie-imdb/" + q.imdbId));
    } catch (e) {
      if (e instanceof TrackerError && e.kind === "permission") return [];
      throw e;
    }
    const imdb = imdbOf(page);
    if (imdb && imdb !== q.imdbId) return [];
    const files: Attachment[] = [];
    for (const row of page.querySelectorAll("table.other-subs tr")) {
      const language = row.querySelector(".sub-lang")?.text.trim();
      const a = row.querySelector('a[href*="/subtitles/"]');
      const path = link(a, c.account.origin);
      if (!language || !a || !/^\/subtitles\/[\w-]+-\d+$/.test(path)) continue;
      const release = a.text.trim().replace(/^subtitle\s+/i, "");
      const rating = Number(row.querySelector(".rating-cell")?.text.trim());
      files.push({
        path,
        language: language === "Big 5" ? "zh-hant" : language,
        release,
        filename: release + ".zip",
        credit: credit(release),
        rating: Number.isInteger(rating) && rating >= 0 && rating <= 10 ? rating : undefined,
        sdh: !!row.querySelector(".hi-subtitle")
      });
    }
    return files;
  },
  async download(c, path) {
    const page = html(await c.get(path));
    const zip = link(page.querySelector("a.download-subtitle"), c.account.origin);
    if (!/^\/subtitle\/[\w-]+-\d+\.zip$/.test(zip) || zip.split("-").pop() !== path.split("-").pop() + ".zip")
      throw new TrackerError("format");
    return c.get(zip, { file: true });
  }
};
