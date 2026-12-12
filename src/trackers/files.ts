import { Worker } from "node:worker_threads";
import AdmZip from "adm-zip";
import { crc32, inflateRawSync } from "node:zlib";
import { decodeSubtitle } from "../text.js";
import { textLines } from "../srt.js";
import { notWrittenIn } from "../subtitlecat.js";
import { episodeMarkerMatches, extractEpisodeMarkers } from "../matching.js";
import { selectEntry } from "../downloads.js";
import type { Ticket } from "./accounts.js";
import { TrackerError, languageOf } from "./model.js";

const max = 4 * 1024 * 1024;
function reject(): never {
  throw new TrackerError("format");
}

function unpack(data: Buffer, t: Ticket) {
  // Reject multi-disk, ZIP64 and oversized directories before constructing
  // entries. Inflate only the chosen member with an independent hard limit.
  const end = data.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (
    end < 0 ||
    data.length < end + 22 ||
    data.readUInt32LE(end + 4) ||
    data.readUInt16LE(end + 10) > 128 ||
    data.readUInt16LE(end + 8) !== data.readUInt16LE(end + 10) ||
    data.readUInt32LE(end + 12) > 262144 ||
    data.readUInt32LE(end + 16) + data.readUInt32LE(end + 12) !== end
  )
    reject();
  const zip = new AdmZip(data);
  let total = 0;
  for (const e of zip.getEntries()) {
    const h = e.header;
    total += h.size;
    if (
      e.entryName.length > 512 ||
      /(?:^|\/)\.\.(?:\/|$)|^\/|[\\:\x00-\x1f]/.test(e.entryName) ||
      ((e.attr >>> 16) & 0xf000) === 0xa000 ||
      h.flags & 1 ||
      ![0, 8].includes(h.method) ||
      total > 32 * 1024 * 1024 ||
      h.size > max ||
      h.size > Math.max(65536, h.compressedSize * 150)
    )
      reject();
  }
  const member = choose(zip.getEntries(), t);
  const compressed = member.getCompressedData();
  const buf = member.header.method === 8 ? inflateRawSync(compressed, { maxOutputLength: max }) : compressed;
  if (buf.length !== member.header.size || crc32(buf) !== member.header.crc >>> 0) reject();
  return buf;
}

function choose<T extends { entryName: string; isDirectory: boolean; header: { size: number } }>(entries: T[], t: Ticket): T {
  // Prefer a labelled file over guessing by byte count in multilingual packs.
  const labelled = entries.map((entry) => {
    const tag = entry.entryName.match(
      /(?:^|[ ._\/-])(pt[-_.]?br|pt[-_.]?pt|pob|brazilian portuguese|zh[-_.]?(?:hans|hant|cn|tw)|[a-z]{2,3}|english|french|spanish|german|italian|portuguese)(?:[._-](?:forced|sdh|hi))?\.[a-z]{3}$/i
    )?.[1];
    const code = tag?.toLowerCase().replace(/^(pt|zh)[_.-]?([a-z]{2,4})$/, "$1-$2");
    return {
      entry,
      lang: code && !["hi", "cc", "sdh", "hd", "rip", "web", "dvd", "sub", "dub", "bd"].includes(code) ? languageOf(code) : undefined
    };
  });
  const own = labelled.filter((item) => item.lang === t.language);
  const genericSpanish = t.language.startsWith("spanish (") ? labelled.filter((item) => item.lang === "spanish") : [];
  const candidates = (own.length ? own : genericSpanish.length ? genericSpanish : labelled.filter((item) => !item.lang)).map(
    (item) => item.entry
  );
  const member = selectEntry(candidates, t.season, t.episode);
  if (!member || !/\.(srt|vtt|ass|ssa|sub)$/i.test(member.entryName)) reject();
  if (
    t.episode &&
    (t.pack || extractEpisodeMarkers(member.entryName).length) &&
    !episodeMarkerMatches(member.entryName, t.season, t.episode)
  )
    reject();
  return member;
}

type RarMember = { entryName: string; isDirectory: false; header: { size: number }; bytes: Int8Array };
let workers = 0;
async function unrar(data: Buffer, t: Ticket, signal: AbortSignal) {
  if (workers >= 2) throw new TrackerError("busy");
  if (data.length > 8 * 1024 * 1024) reject();
  signal.throwIfAborted();
  const worker = new Worker(new URL(import.meta.url.endsWith(".ts") ? "./rar-worker.ts" : "./rar-worker.js", import.meta.url), {
    workerData: Uint8Array.from(data),
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 48 }
  });
  workers++;
  const stop = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
  try {
    const entries = await new Promise<RarMember[]>((resolve, reject) => {
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error()));
      worker.once("message", resolve);
      stop.addEventListener("abort", () => reject(new Error()), { once: true });
    });
    return Buffer.from(choose(entries, t).bytes);
  } catch {
    return reject();
  } finally {
    await worker.terminate();
    workers--;
  }
}

export async function attachmentFile(data: Buffer, t: Ticket, signal: AbortSignal) {
  if (data.subarray(0, 6).equals(Buffer.from("526172211a07", "hex"))) {
    return subtitleFile(await unrar(data, t, signal), { ...t, pack: false }, true);
  }
  return subtitleFile(data, t);
}

export function subtitleFile(data: Buffer, t: Ticket, extracted = false) {
  try {
    if (data.length > 8 * 1024 * 1024) reject();
    if (!extracted && data.subarray(0, 4).equals(Buffer.from("504b0304", "hex"))) data = unpack(data, t);
    else if (t.pack) reject();
    if (!data.length || data.length > max) reject();
    const text = decodeSubtitle(data, t.language)
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .trim();
    if (/^(?:<!|<html|<form|<script|Rar!|PK\x03|\{"|d\d+:)/i.test(text) || /\0|<script\b|<iframe\b/i.test(text)) reject();
    const ext =
      /^\[Events\]/im.test(text) && /^Dialogue:/im.test(text)
        ? /^\[V4 Styles\]/im.test(text)
          ? ".ssa"
          : ".ass"
        : /^WEBVTT\b/i.test(text) || /\d{2}:\d{2}\.\d{3} -->/.test(text)
          ? ".vtt"
          : ".srt";
    const cues = textLines(text, ext);
    if (!cues.some((c) => c.text.trim() && c.end > c.start) || notWrittenIn(text, t.language)) reject();
    return { text: text + "\n", ext };
  } catch {
    return reject();
  }
}
