import { episodeFits, languageOf, numberId, TrackerError, type Provider, type Attachment } from "./model.js";

const base = "/v1.0/";
const languages = new Map([
  ["română", "ro"],
  ["romana", "ro"],
  ["engleză", "en"],
  ["engleza", "en"],
  ["ung", "hu"],
  ["ger", "de"],
  ["gre", "el"],
  ["fre", "fr"]
]);

export const subsro: Provider = {
  id: "subsro",
  name: "Subs.ro",
  origin: "https://api.subs.ro",
  identifiersOnly: true,
  fields: { key: "Subs.ro API key (subs.ro/api)" },
  headers: ({ key }) => ({ "X-Subs-Api-Key": key }),
  description: "Movies and series. Primarily Romanian, plus English and other labeled languages. Uses IMDb. Test checks your API quota.",
  async connect(c) {
    const data = await c.json(base + "quota");
    if (data?.quota?.quota_type !== "api_key") throw new TrackerError("auth");
    if (Number(data.quota.remaining_quota) === 0) throw new TrackerError("limited");
  },
  async search(c, q) {
    const data = await c.json(base + "search/imdbid/" + q.imdbId);
    if (!Array.isArray(data?.items)) throw new TrackerError("format");
    const files: Attachment[] = [];
    for (const item of data.items) {
      const id = numberId(item?.id);
      if (
        !id ||
        (item.type && item.type !== q.type) ||
        (item.imdbid && String(item.imdbid).replace(/^tt/, "").padStart(7, "0") !== q.imdbId.slice(2))
      )
        continue;
      const raw = String(item.language ?? "")
        .trim()
        .toLowerCase();
      const language = languageOf(languages.get(raw) ?? raw);
      if (!language || !q.wanted.includes(language)) continue;
      const title = String(item.title ?? "").slice(0, 160);
      const note = String(item.description ?? "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 320);
      const release = [title, note].filter(Boolean).join(" ");
      if (!episodeFits(release, q)) continue;
      const pack = q.type === "series" && !episodeFits(release, q, true);
      if (pack && !new RegExp("\\b(?:sezon(?:ul)?|season|s)[ ._-]*0*" + q.season + "\\b", "i").test(release)) continue;
      const credit = typeof item.translator === "string" ? item.translator.trim().slice(0, 80) : undefined;
      files.push({ path: base + "subtitle/" + id + "/download", language, release, filename: "", pack, credit });
    }
    return files;
  },
  download(c, path) {
    if (!/^\/v1\.0\/subtitle\/\d+\/download$/.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
