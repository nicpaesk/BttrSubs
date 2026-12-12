import type { Client } from "./client.js";
import { episodeFits, numberId, TrackerError, type Attachment, type Provider, type Query } from "./model.js";

const origin = "https://jimaku.cc";
const filePath = /^\/entry\/(\d+)\/download\/([^/]+)\.(srt|vtt|ass|ssa|zip)$/i;

function pathFor(url: unknown, id: number) {
  if (typeof url !== "string" || url.length > 2000) return;
  try {
    const u = new URL(url, origin);
    if (u.origin !== origin || u.username || u.password || u.search || u.hash) return;
    const decoded = decodeURIComponent(u.pathname);
    if (!/[\\\x00-\x1f]/.test(decoded) && Number(filePath.exec(decoded)?.[1]) === id) return u.pathname;
  } catch {
    return;
  }
}

async function entries(c: Client, tmdb: string, anime: boolean) {
  const params = new URLSearchParams({ tmdb_id: tmdb, anime: String(anime) });
  const result = await c.json("/api/entries/search?" + params);
  if (!Array.isArray(result)) throw new TrackerError("format");
  return result.filter((e) => e?.tmdb_id === tmdb && numberId(e.id) && !e.flags?.unverified);
}

function episode(name: string, q: Query) {
  if (!episodeFits(name, q)) return false;
  if (q.type === "movie") return true;
  // Jimaku's episode parameter is a best-effort filename filter, not a season identifier.
  if (/\bs\d+e\d+|\b\d+x\d+/i.test(name)) return episodeFits(name, q, true);
  const season = name.match(/(?:^|[ ._-])(?:season|s)[ ._-]*(\d{1,3})(?=[ ._-]|$)/i);
  if (season ? Number(season[1]) !== q.season : q.season !== 1) return false;
  return episodeFits(name, q, true) || new RegExp("(?:^|[ ._-])0*" + q.episode + "(?:v\\d+)?(?=[ ._\\[-])", "i").test(name);
}

export const jimaku: Provider = {
  id: "jimaku",
  name: "Jimaku",
  origin,
  description:
    "Japanese films, anime and series. Requires a Jimaku API key and a TMDB key in iTunes & AI. Looks up the exact TMDB movie or series.",
  fields: { key: "Jimaku API key (jimaku.cc/account)" },
  headers: ({ key }, file): Record<string, string> => (file ? {} : { Authorization: key }),
  accepts: (_, wanted) => wanted.includes("japanese"),
  async connect(c) {
    await entries(c, "movie:18148", false);
  },
  async search(c, q) {
    if (!q.wanted.includes("japanese")) return [];
    if (!q.tmdb) throw new TrackerError("identity");
    const id = (q.type === "movie" ? "movie:" : "tv:") + q.tmdb;
    const list = await entries(c, id, false);
    if (!list.length) list.push(...(await entries(c, id, true)));
    const out: Attachment[] = [];
    for (const e of list.slice(0, 3)) {
      const files = await c.json("/api/entries/" + e.id + "/files" + (q.type === "series" ? "?episode=" + q.episode : ""));
      if (!Array.isArray(files)) throw new TrackerError("format");
      for (const f of files) {
        const path = pathFor(f?.url, Number(e.id));
        if (!path || typeof f.name !== "string" || f.size > 8388608 || !episode(f.name, q)) continue;
        if (decodeURIComponent(path.split("/").pop()!) !== f.name) continue;
        out.push({ path, language: "japanese", filename: f.name, release: "", pack: q.type === "series" && /\.zip$/i.test(f.name) });
      }
    }
    return out;
  },
  download(c, path) {
    if (!filePath.test(path)) throw new TrackerError("format");
    return c.get(path, { file: true });
  }
};
