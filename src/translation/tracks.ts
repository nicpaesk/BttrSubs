import { permitted } from "../trackers/accounts.js";
import type { RequestHandler } from "express";
import { cacheKey, readJsonCache, writeFileWhole, cachePath } from "../cache.js";
import { languageTitle, sameLanguage } from "../langcodes.js";
import { languageLabel } from "../variants.js";
import type { Language, Profile } from "../profile.js";
import type { RankedSubtitle } from "../types.js";
import { settingsFor, enabled, type Settings } from "./settings.js";
import { ownerOf, message } from "./store.js";
import { translate } from "./jobs.js";

type Candidate = { code?: string; subtitle: RankedSubtitle; verified: boolean; url: string; off: boolean };
type Offer = { trackerRef?: string; from: string; to: string; path: string; version: string; verified: boolean };
const folder = (owner: string) => "offers/" + owner;
export const sourceLanguages = (s: Settings, targets: Language[]) =>
  enabled(s) ? s.sources.filter((n) => !targets.some((t) => t.name === n)).map((name) => ({ name, code: languageTitle(name) })) : [];

export function choose(s: Settings, target: Language, candidates: Candidate[]) {
  if (!enabled(s)) return;
  if (s.mode === "fallback" && candidates.some((c) => c.code === target.code && !c.off && !c.subtitle.forced)) return;
  const rank = (c: Candidate) =>
    Number(c.verified) * 10000 +
    Number(!c.off) * 5000 +
    Number(c.subtitle.hashMatch === true) * 2000 +
    (c.subtitle.quality ?? 1) * 200 +
    Math.min(100, c.subtitle.releaseMatch ?? 0) -
    s.sources.indexOf(c.code!.toLowerCase()) * 100;
  return candidates
    .filter(
      (c) =>
        c.code &&
        s.sources.includes(c.code.toLowerCase()) &&
        !sameLanguage(c.code, target.name) &&
        (!c.subtitle.tracker || c.subtitle.trackerAI) &&
        !c.subtitle.machine &&
        !c.subtitle.forced &&
        c.subtitle.editionFit !== -1 &&
        !c.subtitle.otherSeason
    )
    .sort((a, b) => rank(b) - rank(a))[0];
}

export async function offers(p: Profile, base: string, s: Settings, targets: Language[], candidates: Candidate[]) {
  if (!enabled(s) || !(s.backend === "api" ? s.model : s.codexModel)) return [];
  const owner = ownerOf(p.prefix);
  const items = await Promise.all(
    targets.map(async (target) => {
      const pick = choose(s, target, candidates);
      if (!pick) return;
      const url = new URL(pick.url);
      const path = url.pathname.slice(p.prefix.length) + url.search;
      const offer: Offer = { ...(pick.subtitle.tracker ? { trackerRef: pick.subtitle.ref } : {}), path, from: languageLabel(pick.code!), to: languageLabel(target.code), version: cacheKey(s), verified: pick.verified };
      const id = cacheKey([owner, offer]);
      await writeFileWhole(cachePath(folder(owner), id + ".json"), JSON.stringify({ expiresAt: Date.now() + 3 * 86400000, data: offer }));
      const label = [
        s.mode === "demand" ? "AI translation on demand" : "AI translation",
        pick.subtitle.tracker ? "Source · " + pick.subtitle.tracker : undefined,
        pick.subtitle.tracker ? pick.subtitle.contributors?.[0]?.displayname : undefined,
        pick.verified ? "Synced source" : undefined,
        pick.subtitle.hearingImpaired ? "SDH" : undefined,
        "BttrSubs"
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        id: "bttr-ai-" + id,
        lang: offer.to,
        label,
        url: base + p.prefix + "/download/ai/" + id + "/subtitle." + (url.pathname.endsWith(".ass") ? "ass" : "srt")
      };
    })
  );
  return items.filter(Boolean);
}

// Only a previously listed source can trigger a paid operation. Ignore player query
// parameters and run the original download handler with the exact source URL.
export const resolveOffer: RequestHandler = async (req, res, next) => {
  if (!req.path.startsWith("/download/ai/")) return next();
  const id = req.path.match(/^\/download\/ai\/([a-f0-9]{64})\/subtitle\.(?:srt|ass)$/)?.[1];
  const p = res.locals.profile as Profile;
  res.set("Cache-Control", "no-store");
  if (!id || !p || req.method !== "GET") {
    res.sendStatus(404);
    return;
  }
  const owner = ownerOf(p.prefix);
  const offer = await readJsonCache<Offer>(folder(owner), id);
  const s = settingsFor(owner);
  if (!offer || (offer.trackerRef && !permitted(owner,offer.trackerRef,true)) || cacheKey([owner, offer]) !== id || !enabled(s) || cacheKey(s) !== offer.version || !offer.path.startsWith("/download/")) {
    res.status(410).send("Refresh subtitles");
    return;
  }
  if (s.mode === "demand" && /prefetch|prerender/i.test([req.get("purpose"), req.get("sec-purpose")].join(" "))) {
    res.status(403).send("Select this subtitle to translate it");
    return;
  }
  res.locals.offer = offer;
  res.locals.startedAI = Date.now();
  req.url = offer.path;
  next();
};

export async function translated(owner: string, offer: Offer, text: string, ass: boolean, start: number) {
  const settings = settingsFor(owner);
  if (cacheKey(settings) !== offer.version) return { error: "Settings changed. Refresh subtitles." };
  const task = translate(owner, { trackerRef: offer.trackerRef, from: offer.from, to: offer.to, text, ass }, settings).then(
    (body) => ({ body }),
    (e) => ({ error: message(e) })
  );
  return Promise.race([
    task,
    new Promise<{ pending: true }>((resolve) => setTimeout(() => resolve({ pending: true }), Math.max(100, 10500 - (Date.now() - start))).unref())
  ]);
}
