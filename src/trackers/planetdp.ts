import { html, link, imdbOf } from "./html.js";
import { TrackerError, episodeFits, languageOf, type Attachment, type Provider } from "./model.js";

const languages = new Map([
  ["türkçe", "tr"],
  ["turkce", "tr"],
  ["ingilizce", "en"],
  ["fransızca", "fr"],
  ["almanca", "de"],
  ["ispanyolca", "es"],
  ["italyanca", "it"],
  ["portekizce", "pt"],
  ["japonca", "ja"],
  ["rusça", "ru"],
  ["arapça", "ar"],
  ["çince", "zh"],
  ["korece", "ko"],
  ["yunanca", "el"]
]);

export const planetdp: Provider = {
  id: "planetdp",
  name: "PlanetDP",
  origin: "https://www.planetdp.org",
  fields: {},
  sessionCookies: true,
  description:
    "Movies and series. Turkish, English and other recognized languages. Requires public access from this server. Interactive challenges stop retrieval.",
  async connect(c) {
    const doc = html(await c.get("/"));
    if (!/planet\s*dp/i.test(doc.querySelector("title")?.text ?? "")) throw new TrackerError("format");
  },
  async search(c, q) {
    const doc = html(await c.get("/movie/search/?title=" + q.imdbId, { redirectPath: /^\/title\/[\w.%/-]+$/ }));
    const table = doc.querySelector("table#subtable");
    if (!table) return [];
    const imdb = imdbOf(doc);
    if (imdb && imdb !== q.imdbId) return [];
    const files: Attachment[] = [];
    for (const body of table.querySelectorAll("tbody")) {
      const rows = body.querySelectorAll("tr.row1, tr.row2");
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const cell = row.querySelector("td.t-content-one");
        const title = cell?.querySelector("a")?.text.trim();
        const raw = cell?.querySelector('[itemprop="subtitleLanguage"]')?.text.trim();
        const path = link(row.querySelector("a.download-btn"), c.account.origin);
        if (!cell || !title || !raw || !/^\/[\w%./-]+(?:\?[\w=&%-]+)?$/.test(path) || /(?:logout|delete|report)/i.test(path)) continue;
        const language = languageOf(languages.get(raw.toLocaleLowerCase("tr")) ?? raw);
        if (!language || !q.wanted.includes(language)) continue;
        const label = cell
          .querySelectorAll("span")
          .map((s) => s.text)
          .join(" ");
        const code = label.match(/\bS\s*:\s*(\d+)\s*-\s*(?:B|E)\s*:\s*(\d+|Paket|Pack)\b/i);
        const pack = !!code && /^(?:Paket|Pack)$/i.test(code[2]);
        if (q.type === "series" ? !code || +code[1] !== q.season || (!pack && +code[2] !== q.episode) : code || /\bS\s*:/i.test(label))
          continue;
        const details = rows[i + 1];
        const version =
          details && !details.querySelector("td.t-content-one")
            ? details.text.match(/Sürüm\s*:\s*([^\r\n]{1,250}?)(?=\s+Not:|\r|\n|$)/i)?.[1]?.trim()
            : "";
        const release = [title, version].filter(Boolean).join(" ");
        if (!episodeFits(release, q)) continue;
        const translator = row.querySelector("td.t-content5")?.text.trim();
        files.push({
          path,
          language,
          release,
          filename: "",
          pack,
          credit: translator && translator !== "-" ? translator.slice(0, 100) : undefined
        });
      }
    }
    return files;
  },
  async download(c, path) {
    const page = html(await c.get(path));
    const button = page.querySelector("a.download_btn_enable");
    const id = button?.getAttribute("rel-id");
    const key = button?.getAttribute("rel-tag");
    const token = page.querySelector('input[name="_token"]')?.getAttribute("value");
    if (!id || !/^\d{1,15}$/.test(id) || !key || !token || key.length > 512 || token.length > 512) throw new TrackerError("blocked");
    return c.get("/subtitle/download", {
      file: true,
      referer: path,
      form: { _token: token, _method: "POST", subtitle_id: id, uniquekey: key, filepath: "" }
    });
  }
};
