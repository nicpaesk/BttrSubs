import { cacheKey } from "../cache.js";
import { cacheGet, cachePut } from "./storage.js";
import type { Client } from "./client.js";
import { numberId, TrackerError, type Provider } from "./model.js";

// CheckSub returns the ZIP inline. Never submit the account to a plaintext fallback.
async function lookup(c: Client, hash: string, size: string, name: string) {
  const { username, password } = c.account.credentials;
  const data = await c.get("/run/CheckSubAgent.php", {
    form: { postAction: "CheckSub", ua: username, ap: password, fs: size, fh: hash, fn: name, n24pref: "1" },
    file: true
  });
  const split = data.indexOf("||");
  const header = data.toString("utf8", 0, split < 0 ? 4096 : Math.min(split, 4096)).trim();
  if (/^login error/i.test(header)) throw new TrackerError("auth");
  if (/^OK-[013](?:\||$)/.test(header)) return;
  if (!header.startsWith("OK-2|") || split < 0 || split > 4096) throw new TrackerError("format");
  const zip = data.subarray(split + 2);
  if (!zip.subarray(0, 4).equals(Buffer.from("504b0304", "hex"))) throw new TrackerError("format");
  const id = numberId(header.match(/\|napisId:(\d+)/i)?.[1]);
  if (!id) throw new TrackerError("format");
  const imdb = header.match(/\|imdb:(?:tt)?(\d+)/i)?.[1];
  return { zip, id, imdb };
}

export const napisy24: Provider = {
  id: "napisy24",
  name: "Napisy24",
  origin: "https://napisy24.pl",
  identifiersOnly: true,
  fields: { username: "Napisy24 username", password: "Napisy24 password" },
  description:
    "Polish movies and episodes by OpenSubtitles hash. Requires filename and byte size. Search sends those three values and receives the ZIP immediately. Test sends a synthetic lookup over HTTPS.",
  accepts: (_, wanted, r) => wanted.includes("polish") && !!r?.filename && !!r.videoSize && !!r.videoHash,
  async connect(c) {
    await lookup(c, "0000000000020000", "131072", "BttrSubs-test.mkv");
  },
  async search(c, q) {
    const name = q.filename?.split(/[\\/]/).pop();
    const hash = q.videoHash?.toLowerCase();
    const size = q.videoSize;
    if (
      !q.wanted.includes("polish") ||
      !name ||
      name.length > 512 ||
      !hash ||
      !/^[a-f0-9]{16}$/.test(hash) ||
      !size ||
      !/^\d{6,15}$/.test(size) ||
      Number(size) < 131072
    )
      return [];
    const hit = await lookup(c, hash, size, name);
    if (!hit || (q.type === "movie" && hit.imdb && Number(hit.imdb) && Number(hit.imdb) !== Number(q.imdbId.slice(2)))) return [];
    const path = "napisy-" + cacheKey([hash, size, hit.id]);
    cachePut(c.account, path, hit.zip.toString("base64"), c.account.retain ? 86400000 : 1800000);
    return [{ path, language: "polish", release: name, filename: "", hashMatch: true }];
  },
  async download(c, path) {
    if (!/^napisy-[a-f0-9]+$/.test(path)) throw new TrackerError("format");
    const data = cacheGet<string>(c.account, path);
    if (!data) throw new TrackerError("missing");
    return Buffer.from(data, "base64");
  }
};
