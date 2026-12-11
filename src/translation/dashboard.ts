import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import express, { type Router } from "express";
import { requireRole, sameOrigin, checkLimit } from "../access.js";
import { appleStats } from "../itunes.js";
import { storeSettings, settingsProblem, isPaused } from "../profile.js";
import { pageHead, uiUrl } from "../ui.js";
import { api } from "./api.js";
import { codex, localAuth, localMode } from "./codex.js";
import { ownerOf, load, message, Problem, save } from "./store.js";
import { settingsFor, parseSettings, publicSettings, enabled } from "./settings.js";
import { authorize, planModels, planStatus, signOut } from "./oauth.js";
import { jobs, manage, totals, usage, testConnection, channel } from "./jobs.js";

function page() {
  return `<!doctype html><html lang="en"><head>${pageHead("iTunes & AI · BttrSubs", { styles: ["extras.css"] })}</head>
  <body><main class="extras">
  <nav><a href="../configure">‹ Configuration</a><a href="/dashboard">Dashboard</a><a href="https://github.com/nicpaesk/BttrSubs/tree/feature/itunes-ai" rel="noreferrer">Source code</a></nav>
  <h1>iTunes &amp; AI translation</h1>
  <p>Changes apply only to this install link. Keep it private. Anyone with the link can request tracks.</p>
  <form id="extras" autocomplete="off">
  <section><h2>Apple TV movies</h2>
  <label><input name="itunes" type="checkbox"> Use iTunes retail subtitles</label>
  <div data-show="itunes">
    <label>TMDB key or read token<input name="tmdb" type="password"></label>
    <label>Regions, up to 16<input name="regions" placeholder="us, gb, ca"></label>
  </div><p id="apple"></p></section>
  <section><h2>AI translation</h2>
  <label>Backend<select name="backend"><option value="disabled">Disabled</option><option value="api">LLM API</option><option value="codex">Codex / ChatGPT subscription</option></select></label>
  <div data-show="ai">
    <p>Cloud providers receive subtitle dialogue, nearby context and your style instructions. No audio or video is sent. Players may prefetch tracks. Requests can use credits or incur charges.</p>
    <label>When to offer<select name="mode"><option value="disabled">Disabled</option><option value="fallback">Fallback only</option><option value="always">Always offer</option><option value="demand">On demand</option></select></label>
    <label>Source languages in preference order<input name="sources" placeholder="english, french"></label>
    <p>Targets follow Languages in Configuration. Choose English Subtitles for ordinary English. The English Dub track is reserved for dub captions.</p>
    <label>Style instructions or glossary<textarea name="instructions" maxlength="1500" rows="3"></textarea></label>
  </div>
  <div data-show="api">
    <label>Provider<select name="provider"><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Google Gemini</option><option value="openrouter">OpenRouter</option><option value="deepseek">DeepSeek</option><option value="mistral">Mistral</option><option value="custom">OpenAI-compatible</option><option value="ollama">Ollama</option></select></label>
    <label>API base URL (server-approved)<input name="endpoint" placeholder="Provider default"></label>
    <label>API key<input name="key" type="password"></label>
    <label>Model ID<input name="model" list="models"></label>
    <label>Temperature (optional)<input type="number" step="0.1" name="temperature" min="0" max="2"></label>
    <label><input name="fallbackPlan" type="checkbox"> Allow ChatGPT plan fallback on repeated API failures</label>
  </div>
  <div data-show="codex">
    <label>Codex authentication<select name="codexAuth"><option value="plan">Sign in with ChatGPT</option><option value="key">OpenAI API key (paid)</option><option value="session">Dedicated local Codex login</option><option value="enterprise">Enterprise Codex access token</option></select></label>
    <label data-show="key">Codex API key<input name="codexKey" type="password"></label>
  </div>
  <div data-show="plan">
    <p>Eligible accounts only. ChatGPT plan limits and purchased credits may apply. Check your <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">ChatGPT usage</a>. A remote server needs a loopback tunnel as described in the guide.</p>
    <button class="btn" type="button" data-do="login">Sign in / reauthorize</button>
    <a id="signin" hidden rel="noopener noreferrer" target="_blank">Continue with ChatGPT ↗</a>
  </div>
  <div data-show="either"><label>Codex model ID<input name="codexModel" list="models"></label>
    <p id="auth"></p><button class="btn" type="button" data-do="logout">Sign out</button></div>
  <datalist id="models"></datalist>
  <div data-show="ai">
    <details><summary>Limits &amp; model settings</summary>
      <label>Reasoning effort, where supported<select name="effort"><option value="">Model default</option><option>minimal</option><option>low</option><option>medium</option><option>high</option><option>xhigh</option></select></label>
      <div class="numbers">
      ${Object.entries({
        context: "Context tokens",
        output: "Output tokens",
        timeout: "Request seconds",
        concurrency: "Concurrent jobs (1–4)",
        tokens: "Daily token budget"
      })
        .map(([k, v]) => `<label>${v}<input type="number" name="${k}"></label>`)
        .join("")}
      </div>
      <div data-show="paid"><p>Enter provider prices per million tokens to estimate costs. Set a hard cap at your provider. Zero disables the local dollar limit.</p>
      <div class="numbers">
      ${Object.entries({ inputRate: "Input USD", outputRate: "Output USD", dollars: "Daily USD limit" })
        .map(([k, v]) => `<label>${v}<input type="number" step="any" name="${k}"></label>`)
        .join("")}
      </div></div>
    </details>
  </div></section>
  <p>Save before checking models, testing or connecting. Saving cancels active jobs.</p>
  <p>Blank keys keep the saved value. Enter <b>remove</b> to delete one. Re-enter the API key when changing providers or endpoints.</p>
  <div class="actions"><button class="btn primary">Save settings</button><button type="button" class="btn" data-do="models" data-show="ai">Check &amp; list models</button>
  <button type="button" class="btn" data-do="test" data-show="ai">Test translation (uses quota)</button></div>
  <p role="status" id="status"></p></form>
  <section><h2>Jobs &amp; usage</h2><p id="stats"></p><div id="jobs"></div>
  <button type="button" class="btn" data-do="refresh">Refresh</button> <button class="btn" type="button" data-do="clear">Clear translations</button></section>
  <script src="${uiUrl("extras.js")}"></script></main></body></html>`;
}

const checking = new Set<string>();
export function dashboard(router: Router) {
  const path = "/configure/extras";
  const gate = requireRole("addon");
  router.get(path, gate, (_req, res) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }).type("html").send(page());
  });
  // Parser errors can quote part of the submitted JSON, including credentials.
  const parse = express.json({ limit: "24kb" });
  router.post(path, gate, checkLimit, (req, res, next) => {
    parse(req, res, (error) => {
      if (error || !req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        res.status(400).json({ error: "Invalid settings request" });
        return;
      }
      next();
    });
  }, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!sameOrigin(req) || !req.is("application/json") || !res.locals.token || !res.locals.profile || isPaused(res.locals.profile.name)) {
      res.sendStatus(403);
      return;
    }
    const owner = ownerOf(res.locals.profile.prefix);
    const { action, id, values } = req.body;
    let s = settingsFor(owner);
    let apple = !!res.locals.settings.itunes;
    try {
      if (action === "save") {
        const updated = parseSettings(values, s);
        apple = values.itunes === true;
        const link = { ...res.locals.settings, itunes: apple };
        const issue = settingsProblem(link);
        if (issue) throw new Problem(issue);
        if (apple && !updated.tmdb) throw new Problem("Enter a TMDB credential to enable iTunes");
        await manage(owner, "cancelAll", "");
        storeSettings(res.locals.token, link);
        save(owner, "settings", (s = updated));
      } else if (action === "login") {
        res.json({ url: authorize(owner) });
        return;
      } else if (action === "logout") {
        await manage(owner, "cancelAll", "");
        if (s.backend === "codex" && localMode(s)) await rm(localAuth(owner, s), { force: true });
        else if (s.backend === "codex" && s.codexAuth === "key") {
          delete s.codexKey;
          s.backend = "disabled";
          save(owner, "settings", s);
        } else await signOut(owner);
      } else if (action === "models") {
        if (s.backend === "disabled" || checking.has(owner) || checking.size >= 4) throw new Problem("Save an active backend and retry");
        checking.add(owner);
        try {
          const signal = AbortSignal.timeout(20000);
          const got = await (s.backend === "api" ? api(s, signal) : s.codexAuth === "plan" ? planModels(owner, signal) : codex(owner, s, signal));
          res.json({ models: got.text.split("\n") });
          return;
        } finally {
          checking.delete(owner);
        }
      } else if (action === "test") {
        res.json({ test: await testConnection(owner, s) });
        return;
      } else if (["cancel", "retry", "clear"].includes(action)) await manage(owner, action, id);
      const managed = s.backend === "codex" && localMode(s);
      const auth = managed
        ? (existsSync(localAuth(owner, s)) ? "Login file present. Test to verify." : "Login required.") +
          " Session directory: cache/codex/" +
          owner +
          "/" +
          s.codexAuth
        : s.backend === "codex" && s.codexAuth === "key"
          ? s.codexKey
            ? "Key saved"
            : "Key missing"
          : planStatus(owner);
      res.json({
        settings: { ...publicSettings(s), itunes: apple, regions: s.regions.join(", "), sources: s.sources.join(", ") },
        auth,
        quota: managed ? load(owner, "quota") : undefined,
        active: enabled(s) ? channel(s) : "Disabled",
        apple: appleStats(owner),
        jobs: jobs(owner),
        usage: usage(owner),
        totals: totals(owner)
      });
    } catch (e) {
      res.status(400).json({ error: message(e) });
    }
  });
}
