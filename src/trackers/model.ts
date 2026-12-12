import type { StremioSubtitleRequest } from "../types.js";
import type { Client } from "./client.js";
import { extractEpisodeMarkers } from "../matching.js";
import { addonLanguage } from "../sources.js";

export type Account = {
  id: string;
  scope: string;
  enabled: boolean;
  origin: string;
  credentials: Record<string, string>;
  priority: number;
  retain: boolean;
  ai: boolean;
  pages: string;
};
export type Query = StremioSubtitleRequest & {
  imdbId: string;
  titles: string[];
  year?: number;
  tvdb?: number;
  tmdb?: number;
  wanted: string[];
};
export type Attachment = {
  path: string;
  language: string;
  release: string;
  filename: string;
  downloads?: number;
  rating?: number;
  credit?: string;
  community?: boolean;
  exact?: boolean;
  pack?: boolean;
  forced?: boolean;
  sdh?: boolean;
};
export interface Provider {
  id: string;
  name: string;
  origin: string;
  forum?: string;
  pages?: boolean;
  fields: Record<string, string>;
  description: string;
  connect(client: Client): Promise<void>;
  search(client: Client, q: Query): Promise<Attachment[]>;
  download(client: Client, path: string): Promise<Buffer>;
}

export class TrackerError extends Error {
  constructor(public kind: "auth" | "limited" | "network" | "format" | "missing" | "permission" | "blocked" | "identity" | "busy") {
    super(
      {
        auth: "Authentication failed or session expired. Renew your credentials and test again.",
        permission: "Subtitle API unavailable or missing search/download permission.",
        identity: "Required title or TVDB identifier unavailable. Check Cinemeta or your optional TMDB key.",
        blocked: "Site denied access or issued a challenge. Retry only where permitted.",
        limited: "Tracker rate limit. Retry after the cooldown.",
        network: "Tracker unavailable or request timed out.",
        format: "Unexpected tracker response or unsafe subtitle file.",
        missing: "Access expired. Refresh the subtitle list.",
        busy: "Tracker busy. Retry shortly."
      }[kind]
    );
  }
}
export const numberId = (v: unknown) => (/^\d{1,15}$/.test(String(v)) && Number(v) > 0 ? Number(v) : undefined);
export const words = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function languageOf(raw: string) {
  const name = raw
    .toLowerCase()
    .replace(/\s*\b(?:sdh|forced|hearing impaired)\b/gi, "")
    .trim();
  const aliases: Record<string, string> = {
    "brazilian portuguese": "pt-br",
    "portuguese (brazil)": "pt-br",
    "portuguese (brazilian)": "pt-br",
    "chinese (simplified)": "zh-hans",
    "chinese (traditional)": "zh-hant",
    "traditional chinese": "zh-hant",
    "simplified chinese": "zh-hans",
    "spanish (latin america)": "es-419"
  };
  return Object.hasOwn(aliases,name) ? addonLanguage(aliases[name]) : addonLanguage(name);
}

export function episodeFits(name: string, q: Query, required = false) {
  const seasons = [...name.matchAll(/\b(?:season[ ._-]*|s)(\d{1,3})(?:\b|e\d)/gi)];
  if (seasons.some((m) => Number(m[1]) !== q.season)) return false;
  const markers = extractEpisodeMarkers(name);
  if (markers.length) return markers.every((m) => m.season === q.season && m.episode === q.episode);
  const ep = name.match(/\b(?:ep?|episode)[ ._-]?(\d{1,4})\b/i);
  if (ep) return q.type === "series" && [q.episode, q.absoluteEpisode].includes(Number(ep[1]));
  return !required;
}

export function titleFits(name: string, q: Query, imdb?: string) {
  if (imdb && imdb !== q.imdbId) return false;
  const normalized = words(name);
  const years: string[] = normalized.match(/\b(?:18|19|20)\d{2}\b/g) ?? [];
  if (q.year && years.length && !years.includes(String(q.year))) return false;
  if (imdb) return true;
  return (
    !!q.year &&
    years.includes(String(q.year)) &&
    q.titles.some((t) => {
      const title = words(t);
      return title && (normalized + " ").startsWith(title + " " + q.year + " ");
    })
  );
}

export function releasePages(raw: string, origin: string) {
  const entries = raw
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (entries.length > 200) throw new TrackerError("format");
  return entries.map((line) => {
    const [id, link, extra] = line.split("=");
    if (
      extra !== undefined ||
      !/^tt\d{5,12}(?::\d{1,4}:\d{1,5})?$/.test(id) ||
      !link?.startsWith(origin + "/") ||
      !/^\/torrent\/\d+(?:-[\p{L}\p{N}._%~-]+)?\/?$/u.test(link.slice(origin.length)) ||
      /%(?![89a-f]\w)/i.test(link)
    )
      throw new TrackerError("format");
    return { id, path: link.slice(origin.length) };
  });
}
