import type { Client } from "./client.js";
import { episodeFits, numberId, TrackerError, type Attachment, type Provider } from "./model.js";
const root = "/api/v1/";
function valid(path: string, kind = "(?:movie|tv)") {
  if (!new RegExp("^/api/v1/download/" + kind + "/[^/?#]+\\.srt\\?", "i").test(path) || /%(?:2f|5c|00)|[\\#]/i.test(path)) return false;
  const params = new URLSearchParams(path.split("?")[1]);
  return params.size === 2 && !!numberId(params.get("movie_id")) && !!numberId(params.get("legenda_id"));
}
const logins: number[] = [];
async function login(c: Client) {
  const now = Date.now();
  while (logins.length && logins[0] <= now - 60000) logins.shift();
  if (logins.length >= 6) throw new TrackerError("limited");
  logins.push(now);
  const { email, password } = c.account.credentials;
  const data = await c.get(root + "login", { json: { email, password }, login: true });
  const jwt = decode(data)?.access_token;
  if (typeof jwt !== "string" || !/^[-\w.]{12,8192}$/.test(jwt)) throw new TrackerError("auth");
  c.session.jwt = jwt;
  c.session.renewAt = now + 55 * 60000;
}
function decode(data: Buffer) {
  try {
    return JSON.parse(data.toString());
  } catch {
    throw new TrackerError("format");
  }
}
async function request(c: Client, path: string, file = false): Promise<Buffer> {
  const reuse = c.session.jwt && (c.session.renewAt ?? 0) > Date.now();
  if (!reuse) await login(c);
  try {
    return await c.get(path, { bearer: c.session.jwt, file });
  } catch (e) {
    if (!reuse || !(e instanceof TrackerError) || e.kind !== "auth") throw e;
    await login(c);
    return c.get(path, { bearer: c.session.jwt, file });
  }
}
export const legendasnet: Provider = {
  id: "legendasnet",
  name: "Legendas.net",
  origin: "https://legendas.net",
  identifiersOnly: true,
  fields: { email: "Legendas.net email", password: "Password" },
  description: "Brazilian Portuguese movies and episodes by IMDb. Uses the public API. Free accounts have 15 downloads per day.",
  accepts: (_, wanted) => wanted.includes("portuguese (br)"),
  connect: login,
  async search(c, q) {
    const series = q.type === "series",
      kind = series ? "tv" : "movie";
    const params = new URLSearchParams({ imdb_id: q.imdbId, per_page: "25" });
    if (series) {
      params.set("tv_season", String(q.season));
      params.set("tv_episode", String(q.episode));
    }
    const data = decode(await request(c, root + "search/" + kind + "?" + params));
    const list = series ? data?.tv_shows : data?.movies;
    if (!Array.isArray(list)) throw new TrackerError("format");
    const out: Attachment[] = [];
    for (const item of list) {
      if (
        typeof item?.path !== "string" ||
        !valid(item.path, kind) ||
        !numberId(item.id) ||
        Number(new URLSearchParams(item.path.split("?")[1]).get("legenda_id")) !== Number(item.id)
      )
        continue;
      if (series && (Number(item.season) !== q.season || Number(item.episode) !== q.episode)) continue;
      if (item.imdb_id && item.imdb_id !== q.imdbId) continue;
      const release = String(item.release_name ?? item.name ?? "");
      if (episodeFits(release, q))
        out.push({
          path: item.path,
          language: "portuguese (br)",
          release,
          filename: "",
          forced: /forced|foreign/i.test(String(item.comment ?? ""))
        });
    }
    return out;
  },
  async download(c, path) {
    if (!valid(path)) throw new TrackerError("format");
    const data = await request(c, path, true);
    if (/^\s*\{/.test(data.toString("utf8", 0, 128))) throw new TrackerError("limited");
    return data;
  }
};
