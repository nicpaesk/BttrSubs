import { execFile } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheKey, cachePath, readJsonCache, writeFileWhole, writeJsonCache } from "./cache.js";
import { addonLanguage } from "./sources.js";
import { languageCode } from "./langcodes.js";
import { toSrt } from "./srt.js";
import { load, save, Problem, message } from "./translation/store.js";
import type { StremioSubtitleRequest, SubSourceSubtitle } from "./types.js";

export interface AppleSettings {
  tmdb?: string;
  regions: string[];
}
export interface AppleTrack {
  tag: string;
  forced: boolean;
  cc: boolean;
  vtt: string;
}
const worker = fileURLToPath(new URL("../adapters/itunes.py", import.meta.url));

export async function runApple(input: object, timeout = 120000): Promise<AppleTrack[]> {
  const cwd = await mkdtemp(join(tmpdir(), "bttr-apple-"));
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        "python3",
        ["-I", worker],
        {
          cwd,
          env: { PATH: process.env.PATH, HOME: cwd, LANG: "C.UTF-8" },
          timeout,
          killSignal: "SIGKILL",
          maxBuffer: 24 * 1024 * 1024
        },
        (error, stdout) => {
          if (error)
            return reject(
              new Problem(error.killed ? "iTunes timeout" : error.code === 2 ? "Rate limited" : "TMDB or iTunes unavailable. Check your credentials.")
            );
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(new Problem("Invalid iTunes response"));
          }
        }
      );
      child.stdin?.on("error", () => {}).end(JSON.stringify(input));
    });
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

export async function appleRecords(tracks: AppleTrack[], wanted: string[]) {
  const unique = new Map<string, SubSourceSubtitle>();
  for (const { tag, vtt, forced, cc } of tracks) {
    const language = addonLanguage(tag.replace(/^(zh-(?:hant|hans))-.+$/i, "$1"));
    if (!language || !wanted.includes(language)) continue;
    // Adjacent segments can repeat a cue. Keep different cuts, translations, tags and timings.
    const cues = [
      ...new Set(
        toSrt(vtt.replace(/\u200b/g, "").replace(/&nbsp;/g, " "), ".vtt")
          .trim()
          .split(/\n\n+/)
          .map((c) => c.replace(/^\d+\n/, "").trim())
          .filter(Boolean)
      )
    ];
    if (!cues.length) continue;
    const srt = cues.map((c, i) => `${i + 1}\n${c}\n`).join("\n");
    const ref = "it" + cacheKey([tag, forced, cc, srt.normalize("NFC").replace(/[ \t]+/g, " ")]).slice(0, 40);
    if (unique.has(ref)) continue;
    await writeFileWhole(cachePath("itunes", ref + ".srt"), srt);
    unique.set(ref, {
      ref,
      subtitleId: parseInt(ref.slice(2, 13), 16),
      movieId: 0,
      language,
      source: "itunes",
      productionType: "Retail",
      files: 1,
      hearingImpaired: cc,
      forced,
      locale: tag,
      releaseInfo: [`iTunes WEB-DL ${tag}`],
      commentary: "Apple TV retail"
    });
  }
  return [...unique.values()];
}

export function readApple(ref: string) {
  if (!/^it[a-f0-9]{40}$/.test(ref)) throw new Error("Invalid iTunes reference");
  return readFile(cachePath("itunes", ref + ".srt"));
}

export const appleStats = (owner: string) =>
  load<{ hits: number; searches: number; tracks: number; failures: number; status: string }>(owner, "apple") ?? {
    hits: 0,
    searches: 0,
    tracks: 0,
    failures: 0,
    status: "No searches yet"
  };
const running = new Map<string, Promise<SubSourceSubtitle[]>>();

export async function itunes(owner: string, request: StremioSubtitleRequest, wanted: string[], settings: AppleSettings, run = runApple) {
  const imdb = request.imdbId;
  if (request.type !== "movie" || !imdb || !/^tt\d{5,12}$/.test(imdb) || !settings.tmdb) return [];
  const languages = [...new Set(wanted.map((n) => languageCode(n)?.split("-")[0]).filter(Boolean))].sort();
  if (wanted.includes("tagalog")) languages.push("fil");
  if (languages.includes("no")) languages.push("nb");
  const input = { imdb, languages, regions: settings.regions, key: settings.tmdb };
  const id = cacheKey([owner, input, [...wanted].sort()]);
  const pending = running.get(id);
  if (pending) return pending;
  if (running.size >= 4) return [];
  const work = (async () => {
    const cached = await readJsonCache<SubSourceSubtitle[]>("itunes", id);
    if (cached) {
      const stats = appleStats(owner);
      stats.hits++;
      save(owner, "apple", stats);
      return cached;
    }
    try {
      const found = await appleRecords(await run(input), wanted);
      await writeJsonCache("itunes", id, found, found.length ? 86400 : 900);
      const stats = appleStats(owner);
      stats.searches++;
      stats.tracks += found.length;
      stats.status = found.length ? "Available" : "No matching tracks";
      save(owner, "apple", stats);
      return found;
    } catch (e) {
      const stats = appleStats(owner);
      stats.failures++;
      stats.status = message(e);
      save(owner, "apple", stats);
      await writeJsonCache("itunes", id, [], 90);
      return [];
    }
  })().finally(() => running.delete(id));
  running.set(id, work);
  return work;
}
