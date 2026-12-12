import type { HTMLElement } from "node-html-parser";
import type { Client } from "./client.js";
import { html, link, imdbOf } from "./html.js";
import { TrackerError, episodeFits, languageOf, words, type Attachment, type Provider, type Query } from "./model.js";

const languages = new Map([
  ["türkçe", "tr"],
  ["turkce", "tr"],
  ["ingilizce", "en"],
  ["fransızca", "fr"],
  ["almanca", "de"],
  ["ispanyolca", "es"],
  ["italyanca", "it"],
  ["portekizce", "pt"],
  ["japonca", "ja"],
  ["rusça", "ru"],
  ["arapça", "ar"],
  ["çince", "zh"],
  ["korece", "ko"],
  ["yunanca", "el"]
]);

const titlePath = /^\/title\/[\p{L}\d_%.-]+\/?$/u;
const subtitlePath = /^\/subtitle\/(?!download(?:\/|$))[\p{L}\d_%.-]+\/?$/u;

function page(data: Buffer) {
  if (/your request was blocked/i.test(data.toString("utf8", 0, 2048))) throw new TrackerError("blocked");
  const doc = html(data);
  if (doc.querySelector(".cf-turnstile, .g-recaptcha, .h-captcha, #challenge-form")) throw new TrackerError("blocked");
  return doc;
}

function titleMatches(el: HTMLElement, q: Query) {
  const name = (el.querySelector("a.movie__title, h1") ?? el.querySelector('a[itemprop="url"]'))?.text.trim();
  if (!name || !q.year) return false;
  const parts = name.match(/^(.+?)\s*\((\d{4})\s*(?:[-–]\s*\d{0,4})?\)$/);
  if (!parts || Number(parts[2]) !== q.year) return false;
  const aka = el.structuredText.match(/\bAka\s*:\s*([^\n]+)/i)?.[1];
  const titles = [parts[1], ...(aka?.split(/\s+\/\s+/) ?? [])].map(words);
  return q.titles.some((t) => titles.includes(words(t)));
}

// IMDb searches can land on a title page or a disambiguation list.
// A text search needs independent evidence of identity, even after a redirect.
async function findTable(c: Client, q: Query) {
  const searches = ["/movie/search/?title=" + q.imdbId];
  if (q.year) {
    for (const title of q.titles.slice(0, 2)) {
      const params = new URLSearchParams({ title, year_date: String(q.year), is_serial: q.type === "series" ? "1" : "0" });
      searches.push("/movie/search?" + params);
    }
  }
  for (const path of searches) {
    const doc = page(await c.get(path, { redirectPath: titlePath }));
    const table = doc.querySelector("#subtable");
    if (table) {
      const imdb = imdbOf(doc);
      if (imdb) return imdb === q.imdbId ? table : undefined;
      if (path === searches[0] || titleMatches(doc, q)) return table;
      continue;
    }
    const exact = new Set<string>();
    const named = new Set<string>();
    const cards = doc.querySelectorAll("div.movie");
    if (!cards.length && !/sonuç bulunamadı|no results/i.test(doc.text) && !doc.querySelector("form#srcform"))
      throw new TrackerError("format");
    for (const card of cards) {
      const href = link(card.querySelector("a.movie__title") ?? card.querySelector('a[itemprop="url"]'), c.account.origin);
      if (!titlePath.test(href)) continue;
      const imdb = imdbOf(card);
      if (imdb === q.imdbId) exact.add(href);
      else if (!imdb && titleMatches(card, q)) named.add(href);
    }
    const matches = exact.size ? exact : named;
    if (matches.size > 1) return;
    if (!matches.size) continue;
    const detail = page(await c.get([...matches][0]));
    const imdb = imdbOf(detail);
    if (!imdb || imdb === q.imdbId) return detail.querySelector("#subtable");
    return;
  }
}

function rowLanguage(row: HTMLElement, flagCell?: HTMLElement) {
  const label = row.querySelector('[itemprop="subtitleLanguage"]');
  const raw = (label?.getAttribute("content") || label?.text || "").trim();
  if (raw) return languageOf(languages.get(raw.toLocaleLowerCase("tr")) ?? raw);
  const flag = (flagCell?.querySelector("img") ?? row.querySelector("img"))?.getAttribute("src");
  const code = flag?.match(/(?:^|\/)(en|tr|fr|sp)\.png(?:\?|$)/i)?.[1].toLowerCase();
  return code && languageOf(code === "sp" ? "es" : code);
}

// Multi-episode rows still need a matching member inside the archive.
function selection(label: string, q: Query) {
  const markers = label.match(/\bS\s*:/gi);
  if (!markers) return q.type === "movie" ? { pack: false } : undefined;
  if (q.type !== "series" || markers.length !== 1 || !q.episode) return;
  const m = label.match(/\bS\s*:\s*(\d+)\s*-\s*[BE]\s*:\s*(.+)$/i);
  if (!m || +m[1] !== q.season) return;
  const value = m[2].trim();
  if (/^(Paket|Pack)$/i.test(value)) return { pack: true };
  const items = value.split(",");
  let found = false;
  for (const item of items) {
    const range = item.trim().match(/^(\d{1,4})(?:\s*[-~–]\s*(\d{1,4}))?$/);
    if (!range) return;
    const start = +range[1],
      end = Number(range[2] ?? start);
    if (end < start) return;
    if (q.episode >= start && q.episode <= end) found = true;
  }
  if (found) return { pack: items.length > 1 || /[-~–]/.test(value) };
}

function attachments(table: HTMLElement, q: Query, origin: string) {
  const files: Attachment[] = [];
  const rows = table.querySelectorAll("tr");
  const byId = new Map(rows.filter((r) => r.id).map((r) => [r.id, r]));
  for (const [i, row] of rows.entries()) {
    const cells = row.querySelectorAll("td");
    const cell = row.querySelector("td.t-content-one") ?? cells[0];
    const anchor = cell?.querySelector("a");
    const title = anchor?.text.trim() || anchor?.getAttribute("title")?.trim() || (row.id.startsWith("row_id") && q.titles[0]);
    const path = link(row.querySelector("a.download-btn") ?? anchor, origin);
    if (!title || !subtitlePath.test(path)) continue;
    const language = rowLanguage(row, cells[1]);
    if (!language || !q.wanted.includes(language)) continue;

    // Older pages split the season and release into two separate rows keyed by subtitle ID.
    const id = row.id.match(/^row_id(\d+)$/)?.[1];
    const alt = id ? byId.get("row_id_alt" + id) : undefined;
    const next = rows[i + 1];
    const paired = next && !next.querySelector("a.download-btn, td.t-content-one") && !next.id.startsWith("row_id") ? next : undefined;
    const note = id ? (byId.get("row_id_note" + id) ?? paired) : paired;
    const spans = (alt ?? cell)?.querySelectorAll("span") ?? [];
    const label = spans
      .map((s) => s.text.trim())
      .filter((v) => /\bS\s*:/i.test(v))
      .join(" ");
    const match = selection(label, q);
    if (!match) continue;
    const version = note?.text
      .match(/Sürüm(?:\s*\/\s*Notlar)?\s*:\s*([^\r\n]{1,250}?)(?=\s*(?:-\s*)?Not(?:lar)?\s*:|\r|\n|$)/i)?.[1]
      ?.trim();
    const release = [title, version].filter(Boolean).join(" ");
    if (!episodeFits(release, q)) continue;
    const translator = (row.querySelector("td.t-content5") ?? cells[4]?.querySelector("a"))?.text.trim();
    files.push({
      path,
      language,
      release,
      filename: "",
      ...match,
      credit: translator && translator !== "-" && !/https?:|[?&=]/i.test(translator) ? translator.slice(0, 100) : undefined
    });
  }
  return files;
}

export const planetdp: Provider = {
  id: "planetdp",
  name: "PlanetDP",
  origin: "https://www.planetdp.org",
  fields: {},
  sessionCookies: true,
  requiresTest: true,
  description:
    "Experimental. The original service appears closed. Movies and series in Turkish, English and other recognized languages. Searches stay off until Test connection finds a listing for tt0120737. Downloads unverified.",
  async connect(c) {
    // A static copy of the homepage can still have a valid title and search form.
    const probe: Query = { type: "movie", id: "tt0120737", imdbId: "tt0120737", titles: [], wanted: ["turkish", "english"] };
    const table = await findTable(c, probe);
    if (!table || !attachments(table, probe, c.account.origin).length) throw new TrackerError("format");
  },
  async search(c, q) {
    const table = await findTable(c, q);
    return table ? attachments(table, q, c.account.origin) : [];
  },
  async download(c, path) {
    if (!subtitlePath.test(path)) throw new TrackerError("format");
    const doc = page(await c.get(path));
    const form = doc.querySelector("form#dlform");
    const action = form?.getAttribute("action");
    if (action && !["#", "subtitle/download", "/subtitle/download", c.account.origin + "/subtitle/download"].includes(action))
      throw new TrackerError("blocked");
    const tokens = (form ?? doc).querySelectorAll('input[name="_token"]');
    const buttons = doc.querySelectorAll("a[rel-id][rel-tag]");
    const enabled = doc.querySelectorAll("a.download_btn_enable[rel-id][rel-tag]");
    const button = enabled.length === 1 ? enabled[0] : form && buttons.length === 1 ? buttons[0] : undefined;
    const id = button?.getAttribute("rel-id");
    const key = button?.getAttribute("rel-tag");
    const token = tokens.length === 1 && tokens[0].getAttribute("value");
    const expected = path.match(/-sub(\d+)\/?$/)?.[1];
    if (!id || !/^\d{1,15}$/.test(id) || (expected && id !== expected) || !key || !token || key.length > 512 || token.length > 512)
      throw new TrackerError("blocked");
    const file = await c.get("/subtitle/download", {
      file: true,
      referer: path,
      form: { _token: token, _method: "POST", subtitle_id: id, uniquekey: key, filepath: "" }
    });
    if (/^\s*(?:<!doctype html|<html|<form|your request was blocked)/i.test(file.toString("utf8", 0, 1024)))
      throw new TrackerError("blocked");
    return file;
  }
};
