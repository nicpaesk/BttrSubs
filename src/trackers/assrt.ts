import type { Client } from "./client.js";
import { TrackerError, episodeFits, titleFits, words, numberId, type Provider, type Attachment } from "./model.js";
const languages = new Map([
  ["eng", "english"],
  ["chs", "chinese (simplified)"],
  ["cht", "chinese (traditional)"]
]);
const tag = (s: string) =>
  s
    .toLowerCase()
    .replace(/^lang/, "")
    .replace(/^english$/, "eng")
    .replace(/^chn$/, "chs")
    .replace(/^twn$/, "cht");
const fileHost = (host: string) => /^https:\/\/file\d+\.assrt\.net$/.test(host);
async function api(c: Client, path: string) {
  const data = await c.json("/v1/" + path);
  if (data?.status === 20001) throw new TrackerError("auth");
  if (data?.status === 30900) throw new TrackerError("limited");
  if (data?.status !== 0) throw new TrackerError("format");
  return data;
}
export const assrt: Provider = {
  id: "assrt",
  name: "ASSRT",
  origin: "https://api.assrt.net",
  fileHost,
  fields: { token: "ASSRT API token (assrt.net/api/doc)" },
  description:
    "English and Chinese films and episodes. Subtitle service provided by https://assrt.net. Requires release evidence. Default quota shared across this server.",
  accepts: (_, wanted) => [...languages.values()].some((l) => wanted.includes(l)),
  async connect(c) {
    const data = await api(c, "user/quota");
    if (!numberId(data.user?.quota)) throw new TrackerError("limited");
  },
  async search(c, q) {
    if (!q.titles.length) return [];
    const series = q.type === "series";
    const marker = series ? "S" + String(q.season).padStart(2, "0") + "E" + String(q.episode).padStart(2, "0") : "";
    const name = q.filename?.split(/[\\/]/).pop() || q.titles[0] + " " + (marker || q.year || "");
    if (name.trim().length < 4) return [];
    const data = await api(c, "sub/search?" + new URLSearchParams({ q: name, is_file: "1", cnt: "15" }));
    if (!Array.isArray(data.sub?.subs)) throw new TrackerError("format");
    const out: Attachment[] = [];
    for (const item of data.sub.subs) {
      const id = numberId(item?.id ?? item?.fileid);
      if (!id) continue;
      const release = [item.videoname, item.sub_name, item.native_name].find(
        (s) =>
          typeof s === "string" &&
          s.length > 0 &&
          s.length <= 450 &&
          episodeFits(s, q, series) &&
          (titleFits(s, q) ||
            (series &&
              q.titles.some((t) => words(s + " ").startsWith(words(t + " " + marker) + " ") || words(s) === words(t + " " + marker))))
      );
      if (!release) continue;
      const codes = Object.entries(item.lang?.langlist ?? {})
        .filter(([, v]) => v)
        .map(([k]) => k);
      const raw = item.m_langn;
      for (const code of Array.isArray(raw) ? raw : [raw]) if (typeof code === "string") codes.push(code);
      const tags = new Set(codes.map(tag));
      for (const [code, language] of languages) {
        if (!tags.has(code) || !q.wanted.includes(language)) continue;
        out.push({ language, release, filename: "", path: [id, code, marker, tags.size === 1 ? "single" : "multi"].join("|") });
      }
    }
    return out;
  },
  async download(c, path) {
    const m = /^(\d+)\|(eng|chs|cht)\|(S\d+E\d+|)\|(single|multi)$/.exec(path);
    if (!m) throw new TrackerError("format");
    const [, id, lang, marker, mode] = m;
    const data = await api(c, "sub/detail?id=" + id);
    const item = data.sub?.subs?.[0];
    if (!item || String(item.id ?? item.fileid) !== id) throw new TrackerError("format");
    const files: { f?: string; url?: string }[] = Array.isArray(item.filelist) && item.filelist.length ? item.filelist : [item];
    const match = files.filter((f) => {
      const name = typeof f?.f === "string" ? f.f : "";
      if (files.length > 1 && marker && !words(name).split(" ").includes(marker.toLowerCase())) return false;
      if (name && !/\.(?:srt|vtt|ass|ssa|sub)$/i.test(name)) return false;
      const codes = words(name)
        .split(" ")
        .map((s) => tag(s === "en" ? "eng" : s))
        .filter((s) => languages.has(s));
      return codes.length ? codes.includes(lang) : mode === "single";
    });
    if (match.length !== 1 || typeof match[0].url !== "string") throw new TrackerError("missing");
    const url = new URL(match[0].url);
    if (url.protocol === "http:") url.protocol = "https:";
    if (
      !fileHost(url.origin) ||
      url.username ||
      url.password ||
      url.hash ||
      !new RegExp("^/(?:download|onthefly)/" + id + "/").test(url.pathname)
    )
      throw new TrackerError("format");
    return c.get(url.pathname + url.search, { host: url.origin, file: true });
  }
};
