import type { Client } from "./client.js";
import { episodeFits, numberId, TrackerError, type Attachment, type Provider } from "./model.js";

const fileOrigin = "https://www.betaseries.com";

async function show(c: Client, imdb: string) {
  const data = await c.json("/shows/display?imdb_id=" + imdb);
  if (data?.show?.imdb_id && data.show.imdb_id !== imdb) return;
  return data?.show;
}

export const betaseries: Provider = {
  id: "betaseries",
  name: "BetaSeries",
  origin: "https://api.betaseries.com",
  fileOrigin,
  identifiersOnly: true,
  fields: { key: "BetaSeries API key" },
  headers: ({ key }) => ({ "X-BetaSeries-Key": key, "X-BetaSeries-Version": "3.0" }),
  description: "Series only. French and English. Resolves an IMDb show to a specific episode. Test looks up a public show.",
  accepts: (type, wanted) => type === "series" && wanted.some((l) => l === "french" || l === "english"),
  async connect(c) {
    if (!numberId((await show(c, "tt0903747"))?.id)) throw new TrackerError("auth");
  },
  async search(c, q) {
    if (q.type !== "series" || q.season === undefined || !q.episode) return [];
    const series = await show(c, q.imdbId);
    const id = numberId(series?.id);
    if (!id) return [];
    const result = await c.json("/shows/episodes?id=" + id + "&season=" + q.season + "&episode=" + q.episode);
    if (!Array.isArray(result?.episodes)) throw new TrackerError("format");
    const matches = result.episodes.filter(
      (e: { season: number; episode: number }) => Number(e?.season) === q.season && Number(e?.episode) === q.episode
    );
    const ep = matches.length === 1 && numberId(matches[0].id);
    if (!ep) return [];
    const data = await c.json("/subtitles/episode?id=" + ep + "&language=all");
    if (!Array.isArray(data?.subtitles)) throw new TrackerError("format");
    const files: Attachment[] = [];
    for (const sub of data.subtitles) {
      const sid = numberId(sub?.id);
      if (!sid || sub.url !== fileOrigin + "/srt/" + sid) continue;
      const filename = typeof sub.file === "string" ? sub.file : "";
      if (!episodeFits(filename, q)) continue;
      const code = String(sub.language).toLowerCase();
      // VO means original version. Avoid relabeling other original languages as English.
      const english = /(?:^|[ ._-])(?:en|eng|english)(?:[ ._-]|$)/i.test(filename) || /^(en|english|anglais)$/i.test(series.language);
      const language = code === "vf" ? "french" : code === "vo" && english ? "english" : undefined;
      if (language && q.wanted.includes(language)) files.push({ path: "/srt/" + sid, language, filename, release: "" });
    }
    return files;
  },
  download(c, path) {
    if (!/^\/srt\/\d+$/.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
