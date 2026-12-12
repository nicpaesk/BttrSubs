import { parse, type HTMLElement } from "node-html-parser";
import { TrackerError } from "./model.js";

export function html(data: Buffer) {
  const text = data.toString("utf8");
  if (!/<[a-z]/i.test(text) || (text.match(/</g)?.length ?? 0) > 50000) throw new TrackerError("format");
  return parse(text);
}

export function link(a: HTMLElement | undefined | null, origin: string) {
  const href = a?.getAttribute("href");
  if (!href || href.length > 500 || /[\\\s#]/.test(href)) return "";
  try {
    const url = new URL(href, origin);
    return url.origin === new URL(origin).origin && !url.username && !url.password ? url.pathname + url.search : "";
  } catch {
    return "";
  }
}

export function imdbOf(row: HTMLElement) {
  return row
    .querySelectorAll("a[href]")
    .map((a) => a.getAttribute("href")?.match(/^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d+)\b/i)?.[1])
    .find(Boolean);
}
export function credit(text: string) {
  return text.match(/(?:translated by|translation by|translator)\s*:?\s*([\p{L}\d._-]{1,48})(?=\s|$)/iu)?.[1];
}
