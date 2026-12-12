import { html, imdbOf, link } from "./html.js";
import { languageOf, TrackerError, episodeFits, type Attachment, type Provider } from "./model.js";

const origin = "https://subf2m.co";
const detail = /^\/subtitles\/[a-z\d-]+\/[a-z_-]+\/\d+$/;
const names = new Map([
  ["brazillian-portuguese", "pt-br"],
  ["brazilian-portuguese", "pt-br"],
  ["ukranian", "uk"],
  ["farsi_persian", "fa"]
]);
// Direct title pages only. The site disallows its search-by-title route.
const ordinal =
  "zero first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(
    " "
  );
export const subf2m: Provider = {
  id: "subf2m",
  name: "SubF2M",
  origin,
  fileOrigin: "https://isubcdn.com",
  fields: {},
  description:
    "Multilingual films and episodes from direct title pages only. Skips pages without the exact IMDb ID and episodes without a matching number.",
  async connect(c) {
    if (!html(await c.get("/")).querySelector('a[href*="/subtitles/"]')) throw new TrackerError("format");
  },
  async search(c, q) {
    const series = q.type === "series";
    if (series && !ordinal[q.season ?? 0]) return [];
    const slugs = new Set(
      q.titles
        .map((t) =>
          t
            .normalize("NFD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .replace(/['’]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
        )
        .filter((s) => s.length >= 1 && s !== "searchbytitle")
    );
    for (const slug of [...slugs].slice(0, 2)) {
      const base = "/subtitles/" + slug + (series ? "-" + ordinal[q.season!] + "-season" : "");
      const data = await c.get(base, { optional: true });
      if (!data.length) continue;
      const page = html(data);
      const header = page.querySelector(".header");
      if (!header || imdbOf(header) !== q.imdbId) continue;
      const files: Attachment[] = [];
      for (const a of page.querySelectorAll("a.download[href]")) {
        const path = link(a, origin);
        if (!detail.test(path) || !path.startsWith(base + "/")) continue;
        const code = path.split("/")[3];
        const language = languageOf(names.get(code) ?? code);
        if (!language || !q.wanted.includes(language)) continue;
        const row = a.closest("li.item");
        const release =
          row
            ?.querySelectorAll(".scrolllist li")
            .map((n) => n.text.trim())
            .filter((v) => episodeFits(v, q, series))
            .join(" ")
            .slice(0, 470) ?? "";
        if (!release) continue;
        const note = row?.querySelector(".comment-col p")?.text ?? "";
        files.push({ path, language, filename: "", release, sdh: /\b(?:SDH|HI)\b/.test(note) && !/(?:non|no)[ -]?HI/i.test(note) });
      }
      if (files.length) return files;
    }
    return [];
  },
  async download(c, path) {
    if (!detail.test(path)) throw new TrackerError("format");
    const doc = html(await c.get(path));
    if (link(doc.querySelector("#downloadButton"), origin) !== path + "/download") throw new TrackerError("format");
    return c.get(path + "/download", {
      referer: path,
      redirectToFileHost: true,
      redirectPath: /^\/subtitles\/[a-z_-]+\/\d{4}\/\d+\/\d+\/[\w.-]+\.zip\?md5=[\w=-]+&expires=\d+$/i
    });
  }
};
