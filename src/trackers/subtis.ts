import { TrackerError, numberId, titleFits, words, type Provider } from "./model.js";
const root = "/v1/subtitle/";
const fileOrigin = "https://yelhsmnvfyyjuamxbobs.supabase.co";
const file = /^\/storage\/v1\/object\/public\/subtitles\/[\w%.,()!-]+\.(?:srt|vtt|ass|ssa)(?:\?download=[^#&]*)?$/i;
export const subtis: Provider = {
  id: "subtis",
  name: "Subt.is",
  origin: "https://api.subt.is",
  fileOrigin,
  fields: {},
  description:
    "Spanish movies. Sends available hash, byte size and video basename. Requires a matching IMDb ID and consistent release metadata.",
  accepts: (t, w, r) => t === "movie" && w.includes("spanish") && !!(r?.filename || r?.videoHash || r?.videoSize),
  async connect(c) {
    const b = await c.get(root + "find/file/name/BttrSubs-test.mkv", { optional: true });
    if (b.length && !b.toString().includes('"subtitle"')) throw new TrackerError("format");
  },
  async search(c, q) {
    if (q.type !== "movie") return [];
    const name = q.filename?.split(/[\\/]/).pop();
    const paths: string[] = [];
    if (q.videoHash && /^[a-f\d]{16}$/i.test(q.videoHash)) paths.push("find/file/hash/" + q.videoHash);
    if (q.videoSize && /^\d{6,15}$/.test(q.videoSize)) paths.push("find/file/bytes/" + q.videoSize);
    if (name && name.length < 420 && !/^\.+$/.test(name))
      paths.push("find/file/name/" + encodeURIComponent(name), "file/alternative/" + encodeURIComponent(name));
    for (const path of paths) {
      const data = await c.get(root + path, { optional: true });
      if (!data.length) continue;
      let json;
      try {
        json = JSON.parse(data.toString());
      } catch {
        throw new TrackerError("format");
      }
      const { title, subtitle: s } = json ?? {};
      if (
        !s ||
        !numberId(s.id) ||
        title?.type !== "movie" ||
        Number(String(title.imdb_id).replace(/^tt/, "")) !== Number(q.imdbId.slice(2))
      )
        continue;
      if (q.year && title.year && Number(title.year) !== q.year) continue;
      const release = String(s.title_file_name ?? "");
      const filename = String(s.subtitle_file_name ?? "");
      // Even an exact IMDb field can accompany a file for the sequel.
      if ([filename, release].some((v) => /\b(?:19|20)\d\d\b/.test(words(v)) && !titleFits(v, q))) continue;
      // Indexer records without validation need independent agreement from both filenames.
      if (s.is_valid === false && (!titleFits(release, q) || !titleFits(filename, q) || !Array.isArray(s.preview) || !s.preview.length))
        continue;
      const hashMatch = s.is_valid !== false && path.startsWith("find/file/hash/");
      if (!hashMatch && !titleFits(release, q) && !titleFits(filename, q)) continue;
      const url = root + "link/" + s.id;
      if (s.subtitle_link !== "https://api.subt.is" + url) continue;
      return [{ language: "spanish", path: url, release, filename, hashMatch }];
    }
    return [];
  },
  download(c, path) {
    if (!/^\/v1\/subtitle\/link\/\d+$/.test(path)) throw new TrackerError("format");
    return c.get(path, { redirectToFileHost: true, redirectPath: file });
  }
};
