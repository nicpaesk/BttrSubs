import { languageCode } from "../langcodes.js";
import { episodeFits, numberId, TrackerError, type Provider, type Attachment } from "./model.js";

// Opt-in contract of HDInnovations/UNIT3D#5599. A site running UNIT3D alone
// is insufficient. Verify the extension and both permissions before querying it.
export const unit3d: Provider = {
  id: "unit3d",
  name: "UNIT3D subtitle API",
  origin: "",
  fields: { token: "API key with search and download permissions" },
  description:
    "Movies and episodes. ISO language codes. Requires an administrator-approved site with subtitle API v1. Sends release filename and size for matching.",
  async connect(c) {
    const s = await c.json("/api/subtitles/status");
    if (
      s?.provider !== "unit3d" ||
      s.status !== "ok" ||
      s.api_version !== 1 ||
      s.permissions?.search !== true ||
      s.permissions.download !== true
    )
      throw new TrackerError("permission");
  },
  async search(c, q) {
    const series = q.type === "series";
    const type = series ? "episode" : "movie";
    const params = new URLSearchParams({ type, imdb_id: q.imdbId, perPage: "50" });
    if (q.tmdb) params.set("tmdb_id", String(q.tmdb));
    if (series) {
      params.set("season", String(q.season));
      params.set("episode", String(q.episode));
      if (q.tvdb) params.set("tvdb_id", String(q.tvdb));
    }
    const codes = q.wanted.map((n) => languageCode(n)?.split("-")[0]).filter(Boolean);
    if (codes.length && codes.length <= 50) params.set("language", [...new Set(codes)].join(","));
    if (q.filename && !/[\\/?#:\x00-\x1f]/.test(q.filename) && q.filename.length < 255) params.set("file_name", q.filename);
    if (numberId(q.videoSize)) params.set("file_size", String(q.videoSize));
    const results: Attachment[] = [];
    for (let page = 1; page <= 3; page++) {
      params.set("page", String(page));
      const response = await c.json("/api/subtitles?" + params);
      if (!Array.isArray(response?.data)) throw new TrackerError("format");
      for (const row of response.data) {
        if (
          !numberId(row?.id) ||
          row.type !== type ||
          !/^\.?(srt|vtt|ass|ssa|sub|zip)$/i.test(row.extension) ||
          (row.pack && !/zip$/i.test(row.extension))
        )
          continue;
        const ids = [
          [numberId(String(row.imdb_id ?? "").replace(/^tt/, "")), Number(q.imdbId.slice(2))],
          [numberId(row.tmdb_id), q.tmdb],
          [numberId(row.tvdb_id), q.tvdb]
        ].filter(([a, b]) => a && b);
        if (!ids.length || ids.some(([a, b]) => a !== b)) continue;
        if (series && ((row.pack !== "series" && Number(row.season) !== q.season) || (!row.pack && Number(row.episode) !== q.episode)))
          continue;
        if (!episodeFits(row.filename + " " + row.release, q)) continue;
        results.push({
          pack: !!row.pack,
          path: "/api/subtitles/" + Number(row.id) + "/download",
          filename: String(row.filename ?? ""),
          language: String(row.language),
          release: String(row.release ?? ""),
          downloads: numberId(row.downloads),
          exact:
            params.has("file_size") &&
            params.has("file_name") &&
            row.release_match?.file_size === true &&
            row.release_match.file_name === true,
          sdh: row.hearing_impaired === true,
          forced: row.forced === true
        });
      }
      if (!(response.meta?.last_page > page)) break;
    }
    return results;
  },
  download: (c, path) => c.get(path, { file: true })
};
