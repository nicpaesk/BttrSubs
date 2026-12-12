import { TrackerError, episodeFits, type Attachment, type Provider } from "./model.js";
import { credit } from "./html.js";

// SubX indexes Subdivx. Only the authenticated JSON and binary API is used.
// Never follow an item-supplied URL with the user's key.
const base = "/api/subtitles/";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function items(result: unknown): unknown[] {
  if (!result || typeof result !== "object" || !("items" in result) || !Array.isArray(result.items)) throw new TrackerError("format");
  return result.items;
}
function spanish(note: string, wanted: string[]) {
  const latin = /\b(?:latino(?:am[eé]ricano)?|latam|es-419|es-la|es-mx|es-ar)\b/i.test(note);
  const spain = /\b(?:castellano|es-es|españa)\b/i.test(note);
  const regional = latin === spain ? "" : latin ? "spanish (la)" : "spanish (eu)";
  if (regional && wanted.includes(regional)) return regional;
  if (wanted.includes("spanish")) return "spanish";
}

export const subdivx: Provider = {
  id: "subdivx",
  name: "Subdivx via SubX",
  origin: "https://subx-api.duckdns.org",
  fields: { token: "SubX API key" },
  description:
    "Spanish movies and TV, including Latin American and European variants where labelled. Sends IMDb ID to the independent SubX service. Test uses one API search.",
  accepts: (_, wanted) => wanted.some((l) => ["spanish", "spanish (la)", "spanish (eu)"].includes(l)),
  async connect(c) {
    items(await c.json(base + "search?imdb_id=tt0773262&limit=1"));
  },
  async search(c, q) {
    const series = q.type === "series";
    const video_type = series ? "episode" : "movie";
    const params = new URLSearchParams({ imdb_id: q.imdbId, video_type, limit: "200" });
    if (series && q.season) params.set("season", String(q.season));
    const files: Attachment[] = [];
    for (const result of items(await c.json(base + "search?" + params))) {
      if (!result || typeof result !== "object") continue;
      const r = result as Record<string, unknown>;
      if (r.imdb_id !== q.imdbId || r.video_type !== video_type || typeof r.id !== "string" || !uuid.test(r.id)) continue;
      if (series && (r.season !== q.season || (r.episode != null && r.episode !== q.episode))) continue;
      if (!series && (r.season != null || r.episode != null || (q.year && r.year && Number(r.year) !== q.year))) continue;
      const pack = series && r.episode == null;
      const note = typeof r.description === "string" ? r.description : "";
      const language = spanish(note, q.wanted);
      const release = [typeof r.title === "string" ? r.title : "", note].join(" ").trim();
      if (!language || !episodeFits(release, q)) continue;
      files.push({
        path: base + r.id + "/download",
        language,
        release: release.slice(0, 490),
        filename: "",
        pack,
        downloads: typeof r.downloads === "number" ? r.downloads : undefined,
        credit: credit(note)
      });
    }
    return files;
  },
  download: (c, path) => c.get(path, { file: true })
};
