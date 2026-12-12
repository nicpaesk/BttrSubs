import type { Client } from "./client.js";
import { episodeFits, languageOf, TrackerError, type Attachment, type Provider } from "./model.js";
import { Problem } from "../translation/store.js";

type Service = Pick<Provider, "id" | "origin" | "name" | "description" | "accepts"> & {
  allowedFile(path: string, prefix: string): boolean;
};

// The personal manifest is a credential. Never use its authority as a network destination.
function prefixOf(raw: string, origin: string) {
  const url = raw.trim().replace(/^stremio:\/\//i, "https://");
  const prefix = url.slice(origin.length, -"/manifest.json".length);
  if (
    !url.startsWith(origin + "/") ||
    !url.endsWith("/manifest.json") ||
    url.length > 2048 ||
    !/^\/[\w.~%+=/-]+$/.test(prefix) ||
    /(?:^|\/)\.{1,2}(?:\/|$)|\/\/|%2[ef]|%5c/i.test(prefix)
  )
    throw new Problem("Use your personal HTTPS or Stremio manifest link from " + origin + ".");
  return prefix;
}

function localFile(raw: unknown, service: Service, prefix: string) {
  if (typeof raw !== "string" || raw.length > 8192 || /[\\\s#]/.test(raw)) return;
  try {
    const url = new URL(raw, service.origin);
    if (url.origin !== service.origin || url.username || url.password || !service.allowedFile(url.pathname, prefix)) return;
    return url.pathname + url.search;
  } catch {
    return;
  }
}

export function personalAddon(service: Service): Provider {
  const prefix = (c: Client) => prefixOf(c.account.credentials.manifest, service.origin);
  return {
    ...service,
    identifiersOnly: true,
    fields: { manifest: "Personal manifest link from " + service.origin },
    validate(credentials) {
      prefixOf(credentials.manifest, service.origin);
    },
    async connect(c) {
      const doc = await c.json(prefix(c) + "/manifest.json");
      if (
        !Array.isArray(doc?.resources) ||
        !doc.resources.some((v: unknown) => v === "subtitles" || (v && typeof v === "object" && "name" in v && v.name === "subtitles"))
      )
        throw new TrackerError("format");
      if (doc.behaviorHints?.configurationRequired || /^demo\b/i.test(String(doc.name))) throw new TrackerError("auth");
    },
    async search(c, q) {
      const base = prefix(c);
      const id = q.imdbId + (q.type === "series" ? ":" + q.season + ":" + q.episode : "");
      const params = new URLSearchParams();
      if (q.filename) params.set("filename", q.filename.split(/[\\/]/).pop()!);
      if (q.videoHash) params.set("videoHash", q.videoHash);
      if (q.videoSize) params.set("videoSize", q.videoSize);
      const result = await c.json(base + "/subtitles/" + q.type + "/" + id + (params.size ? "/" + params : "") + ".json");
      if (!Array.isArray(result?.subtitles)) throw new TrackerError("format");
      const files: Attachment[] = [];
      for (const item of result.subtitles.slice(0, 200)) {
        const path = localFile(item?.url, service, base);
        const language = typeof item?.lang === "string" && languageOf(item.lang);
        if (!path || !language || !q.wanted.includes(language)) continue;
        // Opaque item IDs can contain personal tokens. Never use them as labels.
        const release = [item.label, item.movieReleaseName, item.subtitleFileName, item.title]
          .filter((v) => typeof v === "string" && !v.includes(base.slice(1)) && !/[:/?&=\\]/.test(v))
          .join(" ")
          .slice(0, 350);
        if (!episodeFits(release, q)) continue;
        files.push({
          path,
          language,
          release,
          filename: "",
          machine: item.machine === true || item.ai === true,
          sdh: item.hearingImpaired === true,
          forced: item.forced === true
        });
      }
      return files;
    },
    async download(c, path) {
      if (localFile(path, service, prefix(c)) !== path) throw new TrackerError("format");
      const file = await c.get(path, { file: true });
      // Community Subtitles can return a timed error notice in an otherwise valid SRT.
      if (/^(?:\s*<[^>]+>)*\s*SCS:/im.test(file.toString("utf8", 0, 2500))) throw new TrackerError("missing");
      return file;
    }
  };
}
