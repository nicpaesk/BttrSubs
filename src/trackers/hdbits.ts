import type { Client } from "./client.js";
import { episodeFits, numberId, TrackerError, type Attachment, type Provider } from "./model.js";
import { releaseMatch } from "../matching.js";

async function rows(client: Client, path: string, filter: object) {
  const { username, passkey } = client.account.credentials;
  const response = await client.json("/api/" + path, { username, passkey, ...filter });
  if ([4, 5].includes(Number(response?.status))) throw new TrackerError("auth");
  if (!Array.isArray(response?.data) || (response.status != null && Number(response.status) !== 0)) {
    if (/limit|throttl/i.test(response?.message)) {
      client.session.until = Date.now() + 60000;
      throw new TrackerError("limited");
    }
    throw new TrackerError(response?.message || response?.error ? "auth" : "format");
  }
  return response.data as Record<string, unknown>[];
}

export const hdbits: Provider = {
  id: "hdbits",
  name: "HDBits",
  origin: "https://hdbits.org",
  fields: { username: "Username", passkey: "Passkey" },
  description:
    "Movies by IMDb and episodes by TVDB. Recognized tracker language codes including Brazilian Portuguese. Test looks up IMDb tt0120737.",
  async connect(c) {
    await rows(c, "torrents", { imdb: { id: "0120737" } });
  },
  async search(c, q) {
    const series = q.type === "series";
    if (series && !q.tvdb) return [];
    // The subtitle index only accepts a release ID. Never request torrent files.
    const filter = series ? { tvdb: { id: q.tvdb, season: q.season } } : { imdb: { id: q.imdbId.slice(2) } };
    const releases = await rows(c, "torrents", filter);
    const results: Attachment[] = [];
    const score = (name: string) => releaseMatch({ subtitleId: 0, movieId: 0, language: "", releaseInfo: [name] }, q.filename);
    const matches = releases
      .filter((r) => numberId(r.id) && episodeFits(String(r.name ?? ""), q))
      .map((r) => ({ id: Number(r.id), release: String(r.name ?? "").slice(0, 350) }))
      .sort((a, b) => score(b.release) - score(a.release));
    for (const { id, release } of matches.slice(0, 6)) {
      const entries = await rows(c, "subtitles", { torrent_id: id });
      for (const row of entries) {
        const filename = String(row.filename ?? "");
        const info = String(row.title ?? "");
        const language = String(row.language ?? "").toLowerCase();
        if (
          !numberId(row.id) ||
          !/\.(srt|vtt|ass|ssa|sub|zip)$/i.test(filename) ||
          /\b(extra[s]?|commentary|lyrics)\b/i.test(info + " " + filename) ||
          !episodeFits([release, info, filename].join(" "), q, series && !/\.zip$/i.test(filename))
        )
          continue;
        results.push({
          path: "/getdox.php?id=" + Number(row.id),
          language:
            (
              {
                uk: "en",
                br: "pt-br",
                gr: "el",
                se: "sv",
                cn: "zh-hans",
                hk: "zh-hant",
                cz: "cs",
                dk: "da",
                il: "he",
                kr: "ko",
                si: "sl"
              } as Record<string, string>
            )[language] ?? language,
          pack: series && !episodeFits([release, info, filename].join(" "), q, true),
          release: [release, info].join(" ").trim(),
          filename,
          downloads: numberId(row.downloads)
        });
      }
    }
    return results;
  },
  async download(c, path) {
    const file = await c.get(path + "&passkey=" + encodeURIComponent(c.account.credentials.passkey), { file: true });
    if (file[0] === 123 && file.length < 8192 && /"status"\s*:\s*[45]\b/.test(file.toString())) throw new TrackerError("auth");
    return file;
  }
};
