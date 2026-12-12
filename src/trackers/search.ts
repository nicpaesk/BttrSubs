import { cacheKey, readJsonCache, writeJsonCache } from "../cache.js";
import { metaOf } from "../cinemeta.js";
import { readCapped } from "../net.js";
import { editionFit } from "../matching.js";
import type { StremioSubtitleRequest, SubSourceSubtitle } from "../types.js";
import { cachePut } from "./accounts.js";
import { languageOf, numberId, type Account, type Attachment, type Provider, type Query } from "./model.js";

type Identifiers = { titles: string[]; year?: number; tmdb?: number; tvdb?: number };
const resolving = new Map<string, Promise<Identifiers>>();
export async function identify(r: StremioSubtitleRequest, wanted: string[], apiKey?: string): Promise<Query> {
  const imdbId = r.imdbId!;
  const key = cacheKey(["tracker-title", r.type, imdbId, cacheKey(apiKey ?? "")]);
  const resolve = async (): Promise<Identifiers> => {
    const cached = await readJsonCache<Identifiers>("results", key);
    if (cached) return cached;
    const series = r.type === "series";
    const meta = metaOf(r.type, imdbId).catch(() => undefined);
    const tmdb = async (path: string, params: Record<string, string>) => {
      const headers: Record<string, string> = {};
      if (apiKey!.includes(".")) headers.Authorization = "Bearer " + apiKey;
      else params.api_key = apiKey!;
      const response = await fetch("https://api.themoviedb.org/3/" + path + "?" + new URLSearchParams(params), {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) throw new Error();
      return JSON.parse((await readCapped(response, 1024 * 1024)).toString());
    };
    const result: Identifiers = { titles: [] };
    if (apiKey)
      try {
        const match = await tmdb("find/" + imdbId, { external_source: "imdb_id" });
        const hits = series ? match.tv_results : match.movie_results;
        const id = hits?.length === 1 && numberId(hits[0].id);
        if (id) {
          const info = await tmdb((series ? "tv/" : "movie/") + id, { append_to_response: "alternative_titles,external_ids" });
          if (info.external_ids?.imdb_id === imdbId) {
            result.tmdb = id;
            result.tvdb = numberId(info.external_ids.tvdb_id);
            result.year = Number(String(info.release_date || info.first_air_date).slice(0, 4)) || undefined;
            result.titles = [
              info.original_title,
              info.original_name,
              info.title,
              info.name,
              ...(info.alternative_titles?.titles ?? info.alternative_titles?.results ?? []).map((a: { title: string }) => a.title)
            ];
          }
        }
      } catch {
        /* Cinemeta remains available with a missing or expired TMDB key. */
      }
    const basic = await meta;
    if (basic) {
      result.titles.unshift(basic.name);
      result.tvdb ??= basic.tvdbId;
      result.year ??= basic.year;
    }
    result.titles = [...new Set(result.titles.filter((t) => typeof t === "string" && t.length && t.length <= 200))].slice(0, 50);
    if (result.titles.length) await writeJsonCache("results", key, result, 86400);
    return result;
  };
  if (!resolving.has(key))
    resolving.set(
      key,
      resolve().finally(() => resolving.delete(key))
    );
  return { ...r, imdbId, wanted, ...(await resolving.get(key)!) };
}

export function records(p: Provider, a: Account, q: Query, files: Attachment[]): SubSourceSubtitle[] {
  const seen = new Set<string>();
  const out: SubSourceSubtitle[] = [];
  const secrets = Object.values(a.credentials).filter((v) => v.length >= 5);
  const safeLabel = (label: string) =>
    !!label && label.length <= 500 && !/https?:|passkey|[?&]\w+=|[\x00-\x1f]/i.test(label) && !secrets.some((s) => label.includes(s));
  for (const f of files) {
    const language = languageOf(f.language);
    if (!language || !q.wanted.includes(language) || seen.has(language + ":" + f.path)) continue;
    const releaseInfo = [f.release, f.filename].filter(safeLabel);
    const tags = releaseInfo.join(" ") + " " + f.language;
    const ref = "tr" + a.scope + cacheKey([f.path, q.imdbId, q.season, q.episode, language]).slice(0, 32);
    const record: SubSourceSubtitle = {
      subtitleId: parseInt(ref.slice(-12), 16),
      movieId: 0,
      source: "tracker",
      ref,
      language,
      tracker: p.name,
      trackerAI: a.ai && a.retain,
      priority: a.priority,
      releaseInfo,
      downloads: f.downloads,
      rating: f.rating === undefined ? undefined : { good: f.rating },
      exactRelease: f.exact,
      hashMatch: f.hashMatch,
      episodeTrusted: q.type === "series",
      styled: /\.(?:ass|ssa)$/i.test(f.filename),
      hearingImpaired: f.sdh || /\b(?:sdh|hearing[ .-]impaired|cc)\b/i.test(tags) || (language !== "hindi" && /[ ._-]HI\b/.test(tags)),
      forced: f.forced || /\bforced\b/i.test(tags),
      productionType: f.machine ? "Machine" : f.community || f.credit ? "Translated" : undefined,
      contributors: f.credit && safeLabel(f.credit) ? [{ displayname: f.credit.slice(0, 100) }] : undefined
    };
    if (editionFit(record, q.filename) === -1) continue;
    cachePut(
      a,
      ref,
      { path: f.path, language, season: q.season, episode: q.episode, absolute: q.absoluteEpisode, pack: f.pack },
      a.retain ? 86400000 : 1800000
    );
    seen.add(language + ":" + f.path);
    out.push(record);
    if (out.length >= 100) break;
  }
  return out;
}
