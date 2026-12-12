import { TrackerError, titleFits, words, episodeFits, type Provider, type Attachment } from "./model.js";
import { html, link, imdbOf } from "./html.js";
import type { Client } from "./client.js";
const origin = "https://pipocas.tv";
const languages = new Map([
  ["portuguese (br)", "brasileiro"],
  ["portuguese", "portugues"],
  ["english", "ingles"],
  ["spanish", "espanhol"]
]);
const file = /^\/legendas\/download\/[a-z\d_-]+$/i;
async function login(c: Client) {
  c.session.cookies = {};
  const page = html(await c.get("/login", { login: true }));
  const token = page.querySelector('meta[name="csrf-token"]')?.getAttribute("content");
  if (!token || page.querySelector(".g-recaptcha, .cf-turnstile")) throw new TrackerError("blocked");
  const { username, password } = c.account.credentials;
  await c.get("/login", { login: true, form: { _token: token, username, password } });
  // A redirect alone cannot establish that the account was accepted.
  const home = await c.get("/");
  if (!Object.keys(c.jar()).length || !/logout|terminar sess[oã]o|sair|\/legendas/i.test(home.toString())) throw new TrackerError("auth");
  c.session.renewAt = Date.now() + 30 * 60000;
}
async function request(c: Client, path: string, download = false) {
  const reuse = Object.keys(c.jar()).length && (c.session.renewAt ?? 0) > Date.now();
  if (!reuse) await login(c);
  try {
    return await c.get(path, { file: download });
  } catch (e) {
    if (!reuse || !(e instanceof TrackerError) || e.kind !== "auth") throw e;
    await login(c);
    return c.get(path, { file: download });
  }
}
export const pipocas: Provider = {
  id: "pipocas",
  name: "Pipocas.tv",
  origin,
  sessionCookies: true,
  fields: { username: "Pipocas.tv username", password: "Password" },
  description:
    "Portuguese, Brazilian Portuguese, English and Spanish. Uses your own account. Checks release details before offering films or episodes.",
  accepts: (_, w) => w.some((l) => languages.has(l)),
  connect: login,
  async search(c, q) {
    const out: Attachment[] = [];
    if (!q.titles.length) throw new TrackerError("identity");
    const series = q.type === "series";
    const term = q.titles[0] + (series ? " S" + String(q.season).padStart(2, "0") + "E" + String(q.episode).padStart(2, "0") : "");
    for (const [language, l] of languages) {
      if (!q.wanted.includes(language)) continue;
      const page = html(await request(c, "/legendas?" + new URLSearchParams({ t: "rel", l, page: "1", s: term })));
      const paths = new Set(
        page
          .querySelectorAll("a.text-dark.no-decoration")
          .map((a) => link(a, origin))
          .filter((s) => /^\/legendas\/info\/\d+$/.test(s))
      );
      for (const detail of [...paths].slice(0, 3)) {
        const doc = html(await request(c, detail));
        const release = doc.querySelector("h3.title span.font-normal")?.text.trim();
        const path = link(doc.querySelector('a[href*="/legendas/download/"]'), origin);
        if (!release || !file.test(path) || !episodeFits(release, q, series)) continue;
        const imdb = imdbOf(doc);
        if (
          !titleFits(release, q, imdb) &&
          !(series && !imdb && q.filename && words(q.filename.replace(/\.[^.]+$/, "")) === words(release))
        )
          continue;
        out.push({ language, path, release, filename: "" });
      }
    }
    return out;
  },
  download(c, path) {
    if (!file.test(path)) throw new TrackerError("format");
    return request(c, path, true);
  }
};
