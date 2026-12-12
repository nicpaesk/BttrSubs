import { episodeFits, numberId, TrackerError, type Attachment, type Provider } from "./model.js";

const flag = (value: unknown) => value === true || value === 1 || value === "1";
const root = "/api/v1/";
export const altyazidb: Provider = {
  id: "altyazidb",
  name: "AltyazıDB",
  origin: "https://altyazidb.com",
  identifiersOnly: true,
  fields: { key: "AltyazıDB API key" },
  headers: ({ key }) => ({ "X-API-Key": key }),
  description: "Turkish films, episodes and season packs by IMDb. Uses the v1 API. Test checks your account. Leave off if blocked.",
  accepts: (_, wanted) => wanted.includes("turkish"),
  async connect(c) {
    const data = await c.json(root + "me");
    if (data?.success === false) throw new TrackerError("auth");
    if (data?.success !== true && !data?.data && !data?.user) throw new TrackerError("format");
  },
  async search(c, q) {
    if (!q.wanted.includes("turkish")) return [];
    const files: Attachment[] = [];
    const series = q.type === "series";
    for (const pack of series ? [false, true] : [false]) {
      const params = new URLSearchParams({ imdb_id: q.imdbId, lang: "tr", limit: "50" });
      if (series) {
        params.set("season", String(q.season));
        params.set("episode", pack ? "PAKET" : String(q.episode));
      }
      const result = await c.json(root + "search?" + params);
      if (result?.success === false && !Array.isArray(result?.data)) throw new TrackerError("format");
      if (!Array.isArray(result?.data)) throw new TrackerError("format");
      const movie = result.movie;
      if (movie?.imdb_id && movie.imdb_id !== q.imdbId) continue;
      if (series ? movie?.content_type === "movie" : movie?.content_type === "series") continue;
      for (const item of result.data) {
        const id = numberId(item?.id);
        if (!id || item.language !== "tr" || (item.imdb_id && item.imdb_id !== q.imdbId)) continue;
        const isPack = flag(item.is_package) || item.episode === "PAKET";
        if (
          series
            ? Number(item.season) !== q.season || isPack !== pack || (!pack && Number(item.episode) !== q.episode)
            : Number(item.season) > 0 || Number(item.episode) > 0 || isPack
        )
          continue;
        const versions = Array.isArray(item.versions) ? item.versions.map((v: { file?: string }) => v?.file) : [];
        const names = [...versions, ...(Array.isArray(item.releases) ? item.releases : [])].filter(
          (v) => typeof v === "string" && episodeFits(v, q)
        );
        const release = [...new Set(names)].join(" ").slice(0, 480);
        if (!release && versions.length) continue;
        const path = root + "subtitle?sub_id=" + id + (pack ? "&season=" + q.season + "&episode=" + q.episode : "");
        files.push({
          path,
          language: "turkish",
          release,
          filename: "",
          machine: flag(item.ai_ceviri),
          sdh: flag(item.hearing_impaired),
          forced: flag(item.forced),
          downloads: numberId(item.downloads),
          credit: typeof item.translator === "string" ? item.translator : undefined
        });
      }
    }
    return files;
  },
  download(c, path) {
    if (!/^\/api\/v1\/subtitle\?sub_id=\d+(?:&season=\d+&episode=\d+)?$/.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
