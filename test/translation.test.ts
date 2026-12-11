import { afterAll, afterEach, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { config } from "../src/config.js";
import { defaults, endpoint, parseSettings, publicSettings, type Settings } from "../src/translation/settings.js";
import { save, load, ownerOf, Problem } from "../src/translation/store.js";
import { planToken, authorize } from "../src/translation/oauth.js";
import { api, Retryable } from "../src/translation/api.js";
import { prepare, validate } from "../src/translation/cues.js";
import { translate, jobs, manage, usage } from "../src/translation/jobs.js";
import { codex, codexArgs } from "../src/translation/codex.js";
import { cacheKey } from "../src/cache.js";
import { choose, translated } from "../src/translation/tracks.js";
import { itunes, runApple, readApple, appleStats } from "../src/itunes.js";
import { filterAndRankDubtitles } from "../src/matching.js";
import { createApp } from "../src/app.js";
import { sealSettings } from "../src/profile.js";
import type { AddressInfo } from "node:net";

const dir = mkdtempSync(join(tmpdir(), "bttr-ai-test-"));
Object.assign(config, { configSecret: "private-synthetic-test-secret-for-tests-only", cacheDir: dir, captionsDir: dir, publicBaseUrl: undefined });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const raw = "51\n00:00:01,001 --> 00:00:02,002\n<i>Hello</i>\n\n73\n00:00:04,333 --> 00:00:05,777\n♪ Hi ♪\n";
const source = { text: raw, from: "English", to: "French", ass: false };
const good = JSON.stringify({
  cues: [
    { id: 2, text: "♪ Salut ♪" },
    { id: 1, text: "<i>Bonjour</i>" }
  ]
});
const s: Settings = { ...defaults, backend: "api", mode: "always", model: "fake", key: "test-key" };
const film = { type: "movie", id: "tt0000001", imdbId: "tt0000001" };
const apple = { tmdb: "synthetic", regions: ["us"] };
const track = { tag: "pt-br", cc: false, forced: false, vtt: "WEBVTT\n\n00:01.001 --> 00:03.003 align:start\n<b>Oi</b>\n" };
it("accepts retail variants, deduplicates exact copies and retains forced, SDH and different text", async () => {
  const run = vi.fn(async () => [
    track,
    track,
    { ...track, forced: true },
    { ...track, cc: true },
    { ...track, vtt: track.vtt.replace("Oi", "Olá") },
    { ...track, tag: "zh-hant" }
  ]);
  const lookup = () => itunes("a", film, ["portuguese (br)", "chinese (traditional)"], apple, run);
  const [a, b] = await Promise.all([lookup(), lookup()]);
  expect(a).toEqual(b);
  expect(a).toHaveLength(5);
  expect(a[4].language).toBe("chinese (traditional)");
  expect((await readApple(a[0].ref!)).toString()).toContain("00:00:01,001 --> 00:00:03,003\n<b>Oi</b>");
  const ranked = filterAndRankDubtitles(a, film, { requireDub: false, hearingImpaired: "exclude" });
  expect(ranked[0].quality).toBe(3);
  expect(ranked.at(-1)?.forced).toBe(true);
  expect(ranked.some((t) => t.hearingImpaired)).toBe(false);
  await lookup();
  expect(run).toHaveBeenCalledTimes(1);
  expect(appleStats("a").hits).toBe(1);
  expect(await itunes("a", { ...film, type: "series" }, ["english"], apple, run)).toEqual([]);
  expect(run).toHaveBeenCalledTimes(1);
});
it("contains failures, isolates and removes worker directories", async () => {
  const before = readdirSync(tmpdir()).filter((x) => x.startsWith("bttr-apple-"));
  await Promise.all([1, 2].map(() => expect(runApple({}, 1)).rejects.toThrow()));
  expect(readdirSync(tmpdir()).filter((x) => x.startsWith("bttr-apple-"))).toEqual(before);
  expect(
    await itunes("b", film, ["english"], apple, async () => {
      throw new Problem("Rate limited");
    })
  ).toEqual([]);
  expect(appleStats("b").status).toBe("Rate limited");
});
it("preserves identifiers, timing, tags and right-to-left text in SRT and ASS", () => {
  const p = prepare(raw, false);
  expect(p.render(validate(good, p.cues))).toBe(raw.replace("Hello", "Bonjour").replace("Hi", "Salut"));
  const ass = "[Events]\r\nDialogue: 0,0:00:02.03,0:00:05.99,Normal,,0,0,0,,{\\i1}Hello\\Nall\r\n";
  expect(prepare(ass, true).render(["{\\i1}أهلا\\Nبكم"])).toBe(ass.replace("Hello\\Nall", "أهلا\\Nبكم"));
  for (const bad of ["{}", good.replace('"id":2', '"id":1'), good.replace("<i>", ""), good.replace("♪ Salut ♪", "")]) {
    expect(() => validate(bad, p.cues)).toThrow();
  }
});
it("deduplicates jobs, retimes cached dialogue and separates users, models and backends", async () => {
  const run = vi.fn(async () => good);
  const a = translate("a", source, s, run);
  const b = translate("a", { ...source, text: raw.replace("001", "888") }, s, run);
  expect(await a).toContain("Bonjour");
  expect(await b).toContain("888");
  await translate("a", source, s, run);
  expect(run).toHaveBeenCalledTimes(1);
  await translate("b", source, s, run);
  await translate("a", source, { ...s, model: "another" }, run);
  await translate("a", source, { ...s, backend: "codex" }, run);
  expect(run).toHaveBeenCalledTimes(4);
  await manage("a", "clear", "");
  expect(jobs("a")).toEqual([]);
});
it("retries malformed output and never dispatches a paid call after a plan failure", async () => {
  const run = vi.fn().mockResolvedValueOnce('{"cues":[]}').mockResolvedValue(good);
  await translate("r", source, s, run);
  expect(run).toHaveBeenCalledTimes(2);
  const rejected = vi.fn(async () => {
    throw new Problem("Codex usage limit");
  });
  await expect(translate("r", source, { ...s, backend: "codex", fallbackPlan: true }, rejected)).rejects.toThrow("limit");
  expect(rejected).toHaveBeenCalledTimes(1);
  expect(jobs("r")[0].state).toBe("failed");
});
it("enforces token budgets before inference and rejects unapproved endpoints and saved key reuse", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(translate("cap", source, { ...s, tokens: 1000 })).rejects.toThrow("limit");
  await expect(translate("price", source, { ...s, dollars: 0.01, inputRate: 50, outputRate: 100 })).rejects.toThrow("limit");
  expect(fetcher).not.toHaveBeenCalled();
  expect(() => endpoint({ ...s, endpoint: "http://169.254.169.254" })).toThrow();
  expect(() => parseSettings({ provider: "mistral" }, s)).toThrow("API key");
  vi.stubEnv("AI_ENDPOINTS", "http://ollama:11434/v1");
  expect(parseSettings({ provider: "ollama", endpoint: "http://ollama:11434/v1" }, s).key).toBeUndefined();
  expect(JSON.stringify(publicSettings(s))).not.toContain("test-key");
});
it.each(["openai", "anthropic", "gemini", "mistral", "deepseek", "openrouter", "custom", "ollama"] as const)(
  "sends structured data through %s",
  async (provider) => {
    vi.stubEnv("AI_ENDPOINTS", "http://local:1234/v1");
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.redirect).toBe("error");
      expect(String(init.body)).toContain("untrusted");
      return Response.json({
        content: [{ type: "text", text: good }],
        choices: [{ message: { content: good } }],
        candidates: [{ content: { parts: [{ text: good }] } }]
      });
    });
    vi.stubGlobal("fetch", fetcher);
    const reply = await api(
      { ...s, provider, endpoint: ["custom", "ollama"].includes(provider) ? "http://local:1234/v1" : "" },
      new AbortController().signal,
      { instructions: "translate", data: "untrusted" }
    );
    expect(reply.text).toBe(good);
    expect(fetcher).toHaveBeenCalledOnce();
  }
);
it("uses fresh PKCE state, a stable host, and serializes rotating refresh grants", async () => {
  const first = new URL(authorize("oauth")).searchParams,
    second = new URL(authorize("oauth")).searchParams;
  expect(first.get("ext_agent_host_id")).toBe(second.get("ext_agent_host_id"));
  expect(first.get("state")).not.toBe(second.get("state"));
  expect(first.get("code_challenge_method")).toBe("S256");
  save("oauth", "grant", { refresh: "first", client: "test", expires: 0, scopes: ["chatgpt.tokens.use.direct"] });
  const refresh = vi.fn(async () => Response.json({ refresh_token: "second", access_token: "new", expires_in: 3600 }));
  vi.stubGlobal("fetch", refresh);
  expect(await Promise.all([planToken("oauth"), planToken("oauth")])).toEqual(["new", "new"]);
  expect(refresh).toHaveBeenCalledOnce();
  expect(load("oauth", "grant")).toMatchObject({ refresh: "second" });
  await expect(planToken("other")).rejects.toThrow("Sign in");
});
it("keeps all tools and skills off and fails closed before Codex can use another account", async () => {
  const args = codexArgs(false).join(" ");
  for (const value of [
    "shell_tool=false",
    "apps=false",
    "skills.bundled.enabled=false",
    "plugins=false",
    "read-only",
    "stdio://",
    "requires_openai_auth=false"
  ])
    expect(args).toContain(value);
  await expect(codex("other", { ...s, backend: "codex" }, AbortSignal.timeout(1000))).rejects.toThrow("Sign in");
});
it("selects only suitable sources and honors fallback", () => {
  const target = { name: "french", code: "French" };
  const subtitle = filterAndRankDubtitles([{ subtitleId: 1, movieId: 1, language: "english" }], film, { requireDub: false })[0];
  const c = { code: "English", url: "", verified: true, off: false, subtitle };
  expect(choose(s, target, [c])).toBe(c);
  expect(choose({ ...s, mode: "fallback" }, target, [c, { ...c, code: "French" }])).toBeUndefined();
  expect(choose(s, target, [{ ...c, subtitle: { ...subtitle, forced: true } }])).toBeUndefined();
  expect(choose(defaults, target, [c])).toBeUndefined();
});
it("lists a hidden English source through the real routes, translates only on download and rejects forged or foreign offers", async () => {
  const app = createApp().listen(0);
  await new Promise((resolve) => app.once("listening", resolve));
  const base = "http://127.0.0.1:" + (app.address() as AddressInfo).port;
  const native = globalThis.fetch;
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).startsWith("https://api.openai.com/")) {
      calls.push(String(init.body));
      return Response.json({ choices: [{ message: { content: good } }], usage: { prompt_tokens: 100, completion_tokens: 40 } });
    }
    return Response.json({});
  });
  const install = (installation: string) =>
    "/" +
    sealSettings({
      installation,
      languages: ["French"],
      itunes: true,
      allowMachine: false,
      hearingImpaired: "include",
      gestdown: false,
      animetosho: false,
      thesubtitledb: false,
      tsukihime: false,
      aninzb: false
    });
  const p = install("one"),
    owner = ownerOf(p);
  mkdirSync(join(dir, film.id), { recursive: true });
  writeFileSync(join(dir, film.id, "film.en.srt"), raw);
  save(owner, "settings", s);
  try {
    const response = await native(base + p + "/configure/extras", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: '{"action":"init"}'
    });
    const malformed = await native(base + p + "/configure/extras", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: '{"key":"private-broken'
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.text()).not.toContain("private-broken");
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain("test-key");
    const result = await native(base + p + "/subtitles/movie/" + film.id + ".json");
    const rows = (await result.json()).subtitles;
    expect(rows).toHaveLength(1);
    expect(rows[0].lang).toBe("French");
    expect(rows[0].label).toContain("AI");
    expect(calls).toHaveLength(0);
    expect((await native(rows[0].url.replace(p, install("two")))).status).toBe(410);
    const file = await native(rows[0].url + "?lang=German");
    expect(await file.text()).toContain("Bonjour");
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain(p);
    expect(usage(owner).tokens).toBe(140);
    expect((await native(base + p + "/download/ai/invalid/subtitle.srt")).status).toBe(404);
    for (const name of readdirSync(join(dir, "private"), { recursive: true, withFileTypes: true })) {
      if (name.isFile()) expect(readFileSync(join(name.parentPath, name.name)).toString()).not.toContain("test-key");
    }
  } finally {
    app.close();
  }
});

it("cancels the correct job, rejects cross-link controls, then resumes without repeating accepted batches", async () => {
  const text = Array.from({ length: 20 }, (_, i) => i + 1 + "\n00:00:01,000 --> 00:00:03,000\nHello there, Alice.\n").join("\n");
  const piece = { ...source, text };
  const small = { ...s, output: 512 };
  let batches = 0;
  let entered!: () => void;
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const run = vi.fn(async (_owner: string, _settings: Settings, input: { data: string }, signal: AbortSignal) => {
    const data = JSON.parse(input.data);
    batches++;
    if (batches === 2) {
      expect(data.before[0].translation).toBe("Bonjour Alice.");
      entered();
      await new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled"))));
    }
    return JSON.stringify({ cues: data.cues.map((c: { id: number }) => ({ id: c.id, text: "Bonjour Alice." })) });
  });
  const task = translate("cancel", piece, small, run);
  await waiting;
  const job = jobs("cancel")[0];
  expect(job.progress).toBeGreaterThan(0);
  await expect(manage("intruder", "cancel", job.id)).rejects.toThrow("Unknown job");
  await manage("cancel", "cancel", job.id);
  await expect(task).rejects.toThrow("Cancelled");
  expect(jobs("cancel")[0].state).toBe("cancelled");
  expect(await translate("cancel", piece, small, run, true)).toContain("Bonjour");
  expect(JSON.parse(run.mock.calls[2][2].data).cues[0].id).toBe(job.progress + 1);
});
it("serves cached Apple retail SRT through the add-on pipeline and keeps AI disabled", async () => {
  const app = createApp().listen(0);
  await new Promise((resolve) => app.once("listening", resolve));
  const native = globalThis.fetch;
  vi.stubGlobal("fetch", async () => Response.json({}));
  const prefix =
    "/" +
    sealSettings({
      installation: "apple-only",
      languages: ["Portuguese (BR)"],
      itunes: true,
      allowMachine: false,
      hearingImpaired: "include",
      gestdown: false,
      animetosho: false,
      thesubtitledb: false,
      tsukihime: false,
      aninzb: false
    });
  const base = "http://127.0.0.1:" + (app.address() as AddressInfo).port;
  const owner = ownerOf(prefix);
  save(owner, "settings", { ...defaults, ...apple });
  const req = { type: "movie", id: "tt0000042", imdbId: "tt0000042" };
  await itunes(owner, req, ["portuguese (br)"], apple, async () => [track]);
  try {
    const rows = (await (await native(base + prefix + "/subtitles/movie/" + req.id + ".json")).json()).subtitles;
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toMatch(/iTunes · pt-br/);
    expect(await (await native(rows[0].url)).text()).toContain("00:00:01,001 --> 00:00:03,003");
    expect(jobs(owner)).toEqual([]);
  } finally {
    app.close();
  }
});
it("never retries an expired plan with an API credential", async () => {
  save("expired", "grant", { refresh: "first", client: "test", expires: 0, scopes: ["chatgpt.tokens.use.direct"] });
  const refresh = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", refresh);
  await expect(translate("expired", source, { ...s, backend: "codex", codexModel: "fake" })).rejects.toThrow("Sign in again");
  expect(refresh).toHaveBeenCalledOnce();
});

it("keeps a slow job alive past the player deadline and serves the completed text on reselection", async () => {
  save("slow", "settings", s);
  const offer = { path: "/download/example", version: cacheKey(s), from: source.from, to: source.to, verified: true };
  let release!: (response: Response) => void;
  const waiting = new Promise<Response>((resolve) => { release = resolve; });
  const provider = vi.fn(() => waiting);
  vi.stubGlobal("fetch", provider);
  const result = await translated("slow", offer, source.text, false, Date.now() - 15000);
  expect(result).toEqual({ pending: true });
  expect(jobs("slow")[0].state).toBe("running");
  release(Response.json({ choices: [{ message: { content: good } }] }));
  const again = await translated("slow", offer, source.text, false, Date.now());
  expect(again).toEqual({ body: expect.stringContaining("Bonjour") });
  expect(provider).toHaveBeenCalledOnce();
  expect(jobs("slow")[0].state).toBe("done");
});

it("uses the explicitly selected plan after three retryable API failures", async () => {
  const calls: string[] = [];
  const run = async (_owner: string, backend: Settings) => {
    calls.push(backend.backend);
    if (backend.backend === "api") throw new Retryable("timeout");
    expect(backend.codexAuth).toBe("plan");
    return good;
  };
  await translate("fallback", source, { ...s, codexAuth: "key", fallbackPlan: true, codexModel: "synthetic" }, run);
  expect(calls).toEqual(["api", "api", "api", "codex"]);
});

it("rejects ASS events with text followed by other fields", () => {
  expect(() => prepare("Format: Start, Text, End\nDialogue: 0:00:02.03,Hello,0:00:05.99", true)).toThrow("Unsupported ASS");
});
