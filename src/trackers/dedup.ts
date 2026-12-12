import { readFile, stat } from "node:fs/promises";
import { cacheKey, cachePath } from "../cache.js";
import { storedSubtitleExt, stemOf } from "../downloads.js";
import { refOf } from "../sources.js";
import type { RankedSubtitle } from "../types.js";
import { access, cacheGet, workingDir } from "./accounts.js";

type Track = { subtitle: RankedSubtitle; season?: number; episode?: number; code?: string };
export function privateExt(owner: string, ref: string) {
  try {
    const { a } = access(owner, ref);
    return cacheGet<string>(a, "file-" + ref);
  } catch {
    return;
  }
}

// Compare warm files only. Do not fetch a tracker attachment just to deduplicate.
// Include the script itself (including styling, credits and cue times).
export async function distinctTracks(owner: string, tracks: Track[]) {
  const keep = new Set<number>();
  const seen = new Map<string, number>();
  const hashes = await Promise.all(
    tracks.map(async ({ subtitle: s, season, episode, code }, i) => {
      keep.add(i);
      const ref = refOf(s);
      try {
        let file: string;
        if (s.tracker) {
          const { a } = access(owner, ref);
          const ext = cacheGet<string>(a, "file-" + ref);
          if (!ext) return;
          file = cachePath(workingDir(a.scope), ref + ext);
        } else if (s.source === "itunes") file = cachePath("itunes", ref + ".srt");
        else {
          const ext = await storedSubtitleExt(ref, season, episode, s.pick);
          if (!ext) return;
          file = cachePath("subtitles", stemOf(ref, season, episode, s.pick) + ext);
        }
        if ((await stat(file)).size > 2 * 1024 * 1024) return;
        const text = (await readFile(file, "utf8")).normalize("NFC").replace(/\r\n?/g, "\n").trim();
        return cacheKey([code, !!s.forced, !!s.hearingImpaired, text]);
      } catch {
        return;
      }
    })
  );
  hashes.forEach((hash, i) => {
    if (!hash) return;
    const prev = seen.get(hash);
    if (prev === undefined) seen.set(hash, i);
    else if (tracks[i].subtitle.tracker) keep.delete(i);
    else if (tracks[prev].subtitle.tracker) {
      keep.delete(prev);
      seen.set(hash, i);
    }
  });
  return keep;
}
