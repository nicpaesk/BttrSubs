import { languageOf, titleFits, TrackerError, type Attachment, type Provider } from "./model.js";
import { credit, html, imdbOf, link } from "./html.js";

const forum = "https://forum.karagarga.in";
const login = "/index.php?app=core&module=global&section=login";
export const karagarga: Provider = {
  id: "karagarga",
  name: "Karagarga",
  origin: "https://karagarga.in",
  forum,
  fields: {
    username: "Tracker username",
    password: "Tracker password",
    forumUser: "Forum username (optional)",
    forumPassword: "Forum password (optional)"
  },
  description:
    "The forum disallows crawling. Enable only with explicit permission for both sites. Movies with completed, approved translation entries. English and other explicit language labels. Forum login defaults to your tracker credentials.",
  async connect(c) {
    const { username, password, forumUser, forumPassword } = c.account.credentials;
    c.session.cookies = {};
    await c.get("/takelogin.php", { form: { username, password }, login: true });
    if (!c.jar().pass) throw new TrackerError("auth");
    const page = html(await c.get(login, { forum: true, login: true }));
    const key = page.querySelector("input[name=auth_key]")?.getAttribute("value");
    if (!key || page.querySelector(".g-recaptcha, .h-captcha, .cf-turnstile")) throw new TrackerError("auth");
    await c.get(login + "&do=process", {
      forum: true,
      login: true,
      form: {
        auth_key: key,
        referer: forum + "/",
        ips_username: forumUser || username,
        ips_password: forumPassword || password,
        rememberMe: "1",
        anonymous: "1"
      }
    });
    if (!c.jar(true).pass_hash || !c.jar(true).session_id) throw new TrackerError("auth");
  },
  async search(c, q) {
    if (q.type !== "movie") return [];
    const topics = new Map<string, string>();
    for (const title of q.titles.slice(0, 3)) {
      const doc = html(await c.get("/pots.php?" + new URLSearchParams({ search: title, status: "completed" })));
      for (const row of doc.querySelectorAll('table[cellspacing="5"] tr')) {
        const cells = row.querySelectorAll("td");
        if (cells.length !== 11 || !titleFits(cells[1].text, q, imdbOf(row))) continue;
        const language = cells[5].text.trim();
        if (!q.wanted.includes(languageOf(language) ?? "")) continue;
        const status = cells[9];
        if (!/\bapproved\b/i.test(status.outerHTML) || /\b(?:not approved|unapproved|rejected)\b/i.test(status.outerHTML)) continue;
        const path = link(status.querySelector("a[href]"), forum);
        if (/^\/topic\/\d+[-\w]*\/?$|^\/index\.php\?showtopic=\d+$/.test(path)) topics.set(path, language);
      }
      if (topics.size >= 3) break;
    }
    const files: Attachment[] = [];
    for (const [topic, language] of [...topics].slice(0, 3)) {
      const doc = html(await c.get(topic, { forum: true }));
      for (const post of doc.querySelectorAll("div.post.entry-content")) {
        for (const count of post.querySelectorAll("span.desc.lighter")) {
          const downloads = Number(count.text.trim().split(/\s/)[0]);
          const el = count.parentNode;
          const name = el.querySelector("a[href] strong");
          const path = link(name?.parentNode, forum);
          if (
            !Number.isSafeInteger(downloads) ||
            !name ||
            !/^\/(?:download\/file\.php\?id=[\w-]+|index\.php\?app=core&module=attach&section=attach&attach_id=\d+)$/.test(path)
          )
            continue;
          const filename = name.text.trim();
          if (/\.(rar|7z|exe|torrent|mkv|avi|mp4|pdf|idx|sup)$/i.test(filename)) continue;
          files.push({ path, language, release: filename, filename, downloads, community: true, credit: credit(el.text) });
        }
      }
    }
    return files.sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0));
  },
  download: (c, path) => c.get(path, { forum: true, file: true })
};
