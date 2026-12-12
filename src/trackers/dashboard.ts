import express, { type Router } from "express";
import { randomBytes } from "node:crypto";
import { checkLimit, requireRole, sameOrigin } from "../access.js";
import { isPaused } from "../profile.js";
import { pageHead, uiUrl } from "../ui.js";
import { message, ownerOf, Problem } from "../translation/store.js";
import { revokeTracker } from "../translation/jobs.js";
import { accounts, activeAccounts, approvedSites, parseAccount, providers, replace } from "./accounts.js";
import { sessionFor } from "./client.js";
import { cancel, statistics, testTracker } from "./index.js";
import { TrackerError } from "./model.js";

export function removeTrackers(prefix: string) {
  const owner = ownerOf(prefix);
  for (const a of accounts(owner)) {
    cancel(a.scope);
    revokeTracker(owner, a.scope);
    replace(owner, a.id);
  }
}

export function trackerDashboard(router: Router) {
  const path = "/configure/trackers";
  const gate = requireRole("addon");
  router.get(path, gate, (_req, res) => {
    res
      .set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" })
      .type("html")
      .send(
        '<!doctype html><html lang="en"><head>' +
          pageHead("Tracker Subtitle Sources · BttrSubs", { styles: ["extras.css"] }) +
          '</head><body><main class="extras"><nav><a href="../configure">‹ Configuration</a><a href="extras">iTunes &amp; AI</a><a href="/dashboard">Dashboard</a></nav>' +
          "<h1>Tracker Subtitle Sources</h1><p>Only connect your own authorized accounts. Anyone with this install link can request subtitles. Use a separate private link per person. Save before testing. Leave saved secrets blank to keep them.</p>" +
          "<p>Players and synchronization may fetch a listed track before you select it. Only enable sources that permit this. For late results, refresh the list after 20 seconds.</p>" +
          '<div id="providers"></div><p id="status" role="status"></p><script src="' +
          uiUrl("trackers.js") +
          '"></script></main></body></html>'
      );
  });
  const parse = express.json({ limit: "64kb" });
  router.post(
    path,
    gate,
    checkLimit,
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        !sameOrigin(req) ||
        !req.is("application/json") ||
        !res.locals.token ||
        !res.locals.profile ||
        isPaused(res.locals.profile.name)
      ) {
        res.sendStatus(403);
        return;
      }
      parse(req, res, (err) => {
        if (err || !req.body || typeof req.body !== "object") res.status(400).json({ error: "Invalid settings request" });
        else next();
      });
    },
    async (req, res) => {
      try {
        const owner = ownerOf(res.locals.profile.prefix);
        const { id, action, values } = req.body;
        const p = providers.find((p) => p.id === id);
        // Old installs can erase removed providers without ever loading their adapters.
        const retired = (a: { id: string }) => a.id === "avistaz" || a.id === "cinemaz";
        const inactive = (a: { id: string }) => retired(a) || a.id === "karagarga" || a.id === "planetdp";
        // Limit cleanup to the providers named in the confirmation shown by each dashboard version.
        if (action === "purge-retired" || action === "purge-inactive") {
          for (const a of accounts(owner).filter(action === "purge-retired" ? retired : inactive)) {
            if (a.id === "planetdp" && values?.includePlanetDP !== true) continue;
            revokeTracker(owner, a.scope);
            replace(owner, a.id);
          }
        } else if (action !== "status") {
          if (!p) throw new Problem("Unknown tracker");
          const old = accounts(owner).find((a) => a.id === id);
          if (action === "test") {
            if (!old || !activeAccounts(owner).some((a) => a.id === id)) throw new Problem("Save and enable this provider first");
            await testTracker(owner, old);
          } else {
            if (!["save", "clear", "remove"].includes(action)) throw new Problem("Unknown action");
            const next =
              action === "save"
                ? parseAccount(p, values, old)
                : action === "clear" && old
                  ? { ...old, scope: randomBytes(12).toString("hex") }
                  : undefined;
            if (old) {
              cancel(old.scope);
              revokeTracker(owner, old.scope);
            }
            replace(owner, id, next);
          }
        }
        const all = accounts(owner);
        res.json({
          retired: all.some(retired),
          inactive: all.some(inactive),
          providers: providers.map((p) => {
            const a = all.find((a) => a.id === p.id);
            const s = a && sessionFor(a.scope);
            return {
              id: p.id,
              name: p.name,
              description: p.description,
              fields: p.fields,
              sites: p.origin ? undefined : approvedSites(),
              origin: p.origin ? undefined : a?.origin,
              configured: !!a,
              enabled: !!a?.enabled,
              priority: a?.priority ?? 0,
              retain: !!a?.retain,
              ai: !!a?.ai,
              error: s?.error,
              checked: s?.checked,
              expires: s?.expires,
              until: s?.until,
              stats: a && statistics(a.scope)
            };
          })
        });
      } catch (e) {
        res.status(400).json({ error: e instanceof TrackerError ? e.message : message(e) });
      }
    }
  );
}
