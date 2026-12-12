import { permitted, scopeOf } from "../trackers/accounts.js";
import { setTimeout as sleep } from "node:timers/promises";
import { rm } from "node:fs/promises";
import { cacheKey, cachePath, readJsonCache, writeJsonCache } from "../cache.js";
import { api, Retryable, type Input, type Answer } from "./api.js";
import { codex, localMode } from "./codex.js";
import { prepare, batchAt, validate } from "./cues.js";
import { enabled, settingsFor, type Settings } from "./settings.js";
import { load, save, forget, Problem, message } from "./store.js";

export type Source = { trackerRef?: string; text: string; from: string; to: string; ass: boolean };
type Job = {
  id: string;
  from: string;
  to: string;
  backend: string;
  state: "running" | "done" | "failed" | "cancelled";
  at: number;
  total: number;
  progress: number;
  error?: string;
};
type Usage = {
  day: string;
  tokens: number;
  dollars: number;
  byBackend: Record<string, { requests: number; reported: number; missing: number; cost: number; unpriced: number }>;
};
const active = new Map<string, { owner: string; trackerRef?: string; stop: AbortController; work: Promise<string[]> }>();
export const usage = (owner: string): Usage => {
  const day = new Date().toISOString().slice(0, 10);
  const old = load<Usage>(owner, "usage");
  return old?.day === day ? old : { day, tokens: 0, dollars: 0, byBackend: {} };
};
export const jobs = (owner: string) =>
  (load<Job[]>(owner, "jobs") ?? []).map((j) => {
    if (j.state === "running" && !active.has(j.id)) {
      j.state = "failed";
      j.error = "Interrupted. Retry to resume.";
    }
    return j;
  });
export const totals = (owner: string) =>
  load<{ hits: number; success: number; failed: number }>(owner, "totals") ?? { hits: 0, success: 0, failed: 0 };
function record(owner: string, job: Job) {
  const rows = [job, ...(load<Job[]>(owner, "jobs") ?? []).filter((j) => j.id !== job.id)];
  for (const row of rows.slice(30)) if (!active.has(row.id)) forget(owner, "retry-" + row.id);
  save(
    owner,
    "jobs",
    rows.filter((j, i) => i < 30 || active.has(j.id))
  );
}
export const channel = (s: Settings) =>
  s.backend === "api"
    ? s.provider === "ollama"
      ? "Local Ollama"
      : "API · " + s.provider
    : "Codex · " + { plan: "ChatGPT plan", key: "paid API", enterprise: "enterprise", session: "local session" }[s.codexAuth];

async function request(owner: string, s: Settings, input: Input, stop: AbortSignal) {
  const day = usage(owner);
  const label = channel(s);
  const bucket = (day.byBackend[label] ??= { requests: 0, reported: 0, missing: 0, cost: 0, unpriced: 0 });
  // Reserve before every attempt, including retries. Retain the reservation
  // if the provider cannot confirm how many tokens a failed call used.
  const inputMax = Buffer.byteLength(input.instructions + input.data) + (s.backend === "codex" ? 1200 : 160);
  const tokens = inputMax + s.output;
  const priced = (s.backend === "api" || s.codexAuth === "key") && s.inputRate > 0 && s.outputRate > 0;
  const cost = priced ? (inputMax * s.inputRate + s.output * s.outputRate) / 1e6 : 0;
  if (day.tokens + tokens > s.tokens || (s.dollars && cost && day.dollars + cost > s.dollars))
    throw new Problem("Daily token or spending limit reached");
  day.tokens += tokens;
  day.dollars += cost;
  bucket.requests++;
  bucket.missing++;
  bucket.unpriced++;
  save(owner, "usage", day);
  const signal = AbortSignal.any([stop, AbortSignal.timeout(s.timeout * 1000)]);
  let result: Answer;
  try {
    result = await (s.backend === "api" ? api(s, signal, input) : codex(owner, s, signal, input));
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Retryable(signal.aborted ? "Request timed out" : "Provider connection failed");
  }
  const now = usage(owner);
  if (now.day === day.day) {
    const b = now.byBackend[label];
    const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
    let actual = result.cost;
    if (valid(result.input) && valid(result.output)) {
      b.missing--;
      b.reported += result.input + result.output;
      now.tokens += result.input + result.output - tokens;
      if (!valid(actual) && priced) actual = (result.input * s.inputRate + result.output * s.outputRate) / 1e6;
    }
    if (valid(actual)) {
      b.cost += actual;
      b.unpriced--;
      now.dollars += actual - cost;
    }
    save(owner, "usage", now);
  }
  return result.text;
}

export async function testConnection(owner: string, s: Settings) {
  if (!enabled(s)) throw new Problem("Save an active translation mode first");
  if (active.size >= 8 || [...active.values()].some((j) => j.owner === owner)) throw new Problem("Translation busy");
  const cues = [{ id: 1, text: "Where is the station?" }];
  const { input } = batchAt(s, cues, [], "English", "French");
  const stop = new AbortController();
  const id = cacheKey([owner, "sample"]);
  const work = request(owner, s, input, stop.signal)
    .then((result) => {
      try {
        const lines = validate(result, cues);
        if (lines[0] === cues[0].text) throw new Error();
        return lines;
      } catch {
        throw new Problem("Model returned invalid or unchanged dialogue");
      }
    })
    .finally(() => active.delete(id));
  active.set(id, { owner, stop, work });
  return (await work)[0];
}

type Runner = typeof request;
function translationFolder(owner:string, source:Source) {
  return "translations/"+owner+(source.trackerRef ? "/"+scopeOf(source.trackerRef) : "");
}
function checkSource(owner:string, source:Source) {
  if (source.trackerRef && !permitted(owner,source.trackerRef,true)) throw new Problem("Tracker access expired. Refresh subtitles.");
}
async function generate(owner: string, settings: Settings, source: Source, job: Job, signal: AbortSignal, run: Runner) {
  const { cues } = prepare(source.text, source.ass);
  const dir = translationFolder(owner,source);
  let s = settings;
  const done = (await readJsonCache<string[]>(dir, job.id)) ?? [];
  job.progress = done.length;
  while (done.length < cues.length) {
    const { batch, input } = batchAt(s, cues, done, source.from, source.to);
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      checkSource(owner,source);
      try {
        const response = await run(owner, s, input, signal);
        let accepted;
        try {
          accepted = validate(response, batch);
        } catch {
          throw new Retryable("Missing, malformed or incomplete translated cues");
        }
        done.push(...accepted);
        break;
      } catch (e) {
        if (e instanceof Retryable && attempt < 2) {
          await sleep(500 * 2 ** attempt, undefined, { signal });
          continue;
        }
        // One-way opt-in. Never turn a plan failure into an API bill.
        if (s.backend === "api" && s.fallbackPlan && e instanceof Retryable) {
          s = { ...s, backend: "codex", codexAuth: "plan", fallbackPlan: false };
          job.backend = channel(s);
          attempt = -1;
          continue;
        }
        throw e;
      }
    }
    signal.throwIfAborted();
    if (done.length === cues.length && done.every((line, i) => line === cues[i].text)) throw new Problem("Provider returned unchanged dialogue");
    checkSource(owner,source);
    await writeJsonCache(dir, job.id, done, 14 * 86400);
    job.progress = done.length;
    record(owner, job);
  }
  return done;
}

export async function translate(owner: string, source: Source, s = settingsFor(owner), run: Runner = request, retry = false) {
  if (!enabled(s)) throw new Problem("Translation disabled");
  checkSource(owner,source);
  const file = prepare(source.text, source.ass);
  const id = cacheKey([
    2,
    owner,
    ...(source.trackerRef ? [scopeOf(source.trackerRef)] : []),
    file.cues,
    source.from,
    source.to,
    source.ass,
    s.backend,
    s.backend === "api"
      ? [s.provider, s.model, s.endpoint, s.temperature, s.fallbackPlan, s.fallbackPlan ? s.codexModel : null]
      : [s.codexAuth, s.codexModel],
    s.instructions,
    s.effort,
    s.context,
    s.output
  ]);
  const pending = active.get(id);
  if (pending) return file.render(await pending.work);
  const prior = jobs(owner).find((j) => j.id === id);
  if (!retry && prior && ["failed", "cancelled"].includes(prior.state)) throw new Problem(prior.error ?? "Retry in the dashboard");
  const limit = s.backend === "codex" && localMode(s) ? 1 : s.concurrency;
  if (active.size >= 8 || [...active.values()].filter((j) => j.owner === owner).length >= limit)
    throw new Problem("Translation busy. Retry shortly.");
  const stop = new AbortController();
  const job: Job = {
    id,
    from: source.from,
    to: source.to,
    at: Date.now(),
    state: "running",
    backend: channel(s),
    total: file.cues.length,
    progress: 0
  };
  const work = Promise.resolve()
    .then(async () => {
      const cached = await readJsonCache<string[]>(translationFolder(owner,source), id);
      if (cached?.length === file.cues.length) {
        const t = totals(owner);
        t.hits++;
        save(owner, "totals", t);
        return cached;
      }
      save(owner, "retry-" + id, source);
      record(owner, job);
      const timeout = AbortSignal.timeout(3600000);
      try {
        const result = await generate(owner, s, source, job, AbortSignal.any([stop.signal, timeout]), run);
        job.state = "done";
        forget(owner, "retry-" + id);
        const t = totals(owner);
        t.success++;
        save(owner, "totals", t);
        return result;
      } catch (e) {
        job.state = stop.signal.aborted ? "cancelled" : "failed";
        job.error = stop.signal.aborted ? "Cancelled" : timeout.aborted ? "Job timed out" : message(e);
        const t = totals(owner);
        t.failed++;
        save(owner, "totals", t);
        throw new Problem(job.error);
      } finally {
        record(owner, job);
      }
    })
    .finally(() => active.delete(id));
  active.set(id, { owner, stop, work, trackerRef: source.trackerRef });
  return file.render(await work);
}

export async function manage(owner: string, action: string, id: string) {
  const running = [...active.values()].filter((j) => j.owner === owner);
  if (action === "cancelAll") {
    running.forEach((j) => j.stop.abort());
    await Promise.allSettled(running.map((j) => j.work));
    return;
  }
  if (action === "clear") {
    if (running.length) throw new Problem("Cancel active jobs first");
    for (const j of jobs(owner)) forget(owner, "retry-" + j.id);
    forget(owner, "jobs");
    forget(owner, "totals");
    await rm(cachePath("translations", owner), { recursive: true, force: true });
    return;
  }
  const job = jobs(owner).find((j) => j.id === id);
  if (!job) throw new Problem("Unknown job");
  if (action === "cancel") active.get(id)?.stop.abort();
  if (action === "retry" && ["failed", "cancelled"].includes(job.state)) {
    const source = load<Source>(owner, "retry-" + id);
    if (!source) throw new Problem("Select the track again");
    checkSource(owner,source);
    const settings = settingsFor(owner);
    if (!enabled(settings) || job.backend !== channel(settings)) throw new Problem("Backend changed. Reopen the title to select a new track.");
    if (running.length >= settings.concurrency || active.size >= 8) throw new Problem("Translation busy. Retry shortly.");
    void translate(owner, source, settings, request, true).catch(() => {});
  }
}

export function revokeTracker(owner:string,scope:string) {
  for (const task of active.values()) {
    if (task.owner===owner && task.trackerRef && scopeOf(task.trackerRef)===scope) task.stop.abort();
  }
  for (const job of jobs(owner)) {
    const source=load<Source>(owner,"retry-"+job.id);
    if (source?.trackerRef && scopeOf(source.trackerRef)===scope) forget(owner,"retry-"+job.id);
  }
}
