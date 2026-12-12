import { html, link } from "./html.js";
import { TrackerError, words, numberId, type Provider, type Attachment } from "./model.js";
const origin = "https://www.subtitulamos.tv";
const labels = new Map([
  ["english", "english"],
  ["français", "french"],
  ["español", "spanish"],
  ["português (brasil)", "portuguese (br)"],
  ["português (portugal)", "portuguese"],
  ["português", "portuguese"],
  ["català", "catalan"],
  ["galego", "galician"]
]);
// The properties editor contains malformed heading tags. Ignore inert templates before parsing.
function episodePage(data: Buffer) {
  return html(Buffer.from(data.toString().replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, "")));
}
const episode = /^\/episodes\/\d+\/[\w-]+$/;
const sub = /^\/subtitles\/\d+\/download$/;
export const subtitulamos: Provider = {
  id: "subtitulamos",
  name: "Subtitulamos.tv",
  origin,
  fields: {},
  description:
    "TV series. Spanish and Latin American variants, English, French, Portuguese, Catalan and Galician. Matches show title and episode.",
  accepts: (t, w) => t === "series" && [...labels.values()].some((l) => w.includes(l)),
  async connect(c) {
    if (!Array.isArray(await c.json("/search/query?q=House"))) throw new TrackerError("format");
  },
  async search(c, q) {
    if (q.type !== "series" || !q.episode || !q.season) return [];
    for (const title of q.titles.slice(0, 2)) {
      const hits = await c.json("/search/query?q=" + encodeURIComponent(title));
      if (!Array.isArray(hits)) throw new TrackerError("format");
      const ids = new Set<number>();
      for (const hit of hits) {
        const id = numberId(hit?.show_id);
        if (id && typeof hit.show_name === "string" && [words(title), words(title + " " + q.year)].includes(words(hit.show_name)))
          ids.add(id);
      }
      if (!ids.size) continue;
      if (ids.size !== 1) return [];
      let doc = episodePage(await c.get("/shows/" + [...ids][0], { redirectPath: /^\/episodes\/\d+$/ }));
      let path = "";
      for (const [selector, num] of [
        ["#season-choices", q.season],
        ["#episode-choices", q.episode]
      ] as const) {
        const a = doc.querySelectorAll(selector + " a.choice").find((n) => Number(n.text) === num);
        path = link(a, origin);
        if (!a || !episode.test(path)) return [];
        if (!a.classList.contains("selected")) doc = episodePage(await c.get(path));
      }
      const name = words(doc.querySelector("#show-name h1")?.text ?? "");
      if (
        ![words(title), words(title + " " + q.year)].includes(name) ||
        words(doc.querySelector("#episode-numbers")?.text ?? "") !== q.season + "x" + String(q.episode).padStart(2, "0")
      )
        return [];
      const out: Attachment[] = [];
      for (const group of doc.querySelectorAll(".language-container")) {
        const label = group.querySelector(".language-name")?.text.trim() ?? "";
        const language = /^español\b/i.test(label) ? "spanish" : labels.get(label.toLowerCase());
        if (!language || !q.wanted.includes(language)) continue;
        for (const v of group.querySelectorAll(".version-container")) {
          const url = link(v.querySelector('a[href$="/download"]'), origin);
          if (sub.test(url))
            out.push({
              path: path + "|" + url,
              release: label + " " + (v.querySelector("p.bold")?.text.trim() ?? ""),
              language,
              filename: ""
            });
        }
      }
      return out;
    }
    return [];
  },
  download(c, path) {
    const [referer, url] = path.split("|");
    if (!episode.test(referer) || !sub.test(url)) throw new TrackerError("format");
    return c.get(url, { file: true, referer });
  }
};
