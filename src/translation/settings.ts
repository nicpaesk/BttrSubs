import { Problem, load } from "./store.js";
import { LANGUAGE_CODES } from "../langcodes.js";

export const endpoints = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1",
  deepseek: "https://api.deepseek.com",
  mistral: "https://api.mistral.ai/v1",
  custom: "",
  ollama: ""
};
export type Provider = keyof typeof endpoints;
export type Settings = {
  tmdb?: string;
  regions: string[];
  backend: "disabled" | "api" | "codex";
  mode: "disabled" | "fallback" | "always" | "demand";
  provider: Provider;
  endpoint: string;
  key?: string;
  model: string;
  codexAuth: "plan" | "key" | "session" | "enterprise";
  codexKey?: string;
  codexModel: string;
  fallbackPlan: boolean;
  sources: string[];
  instructions: string;
  effort: string;
  temperature?: number;
  context: number;
  output: number;
  timeout: number;
  concurrency: number;
  tokens: number;
  dollars: number;
  inputRate: number;
  outputRate: number;
};
export const defaults: Settings = {
  regions: ["us", "gb", "ca"],
  backend: "disabled",
  mode: "disabled",
  provider: "openai",
  endpoint: "",
  model: "",
  codexAuth: "plan",
  codexModel: "",
  fallbackPlan: false,
  sources: ["english"],
  instructions: "",
  effort: "",
  context: 16384,
  output: 4096,
  timeout: 90,
  concurrency: 1,
  tokens: 300000,
  dollars: 0,
  inputRate: 0,
  outputRate: 0
};
export const settingsFor = (owner: string) => load<Settings>(owner, "settings") ?? defaults;
export const enabled = (s: Settings) => s.backend !== "disabled" && s.mode !== "disabled";
export function endpoint(s: Settings) {
  const base = (s.endpoint || endpoints[s.provider]).replace(/\/+$/, "");
  const approved = (process.env.AI_ENDPOINTS ?? "").split(",").map((x) => x.trim().replace(/\/+$/, ""));
  if (!base || (base !== endpoints[s.provider] && !approved.includes(base)))
    throw new Problem("The server operator must approve this exact API base in AI_ENDPOINTS.");
  const url = new URL(base);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Problem("Invalid endpoint");
  return base;
}

export function parseSettings(raw: Record<string, unknown>, old: Settings): Settings {
  const s = { ...old };
  const bad = (key: string): never => {
    throw new Problem("Invalid setting " + key);
  };
  const text = (key: string, limit = 180) => {
    const value = raw[key];
    return typeof value === "string" && value.length <= limit ? value.trim() : bad(key);
  };
  const choices = {
    backend: ["disabled", "api", "codex"],
    mode: ["disabled", "fallback", "always", "demand"],
    provider: Object.keys(endpoints),
    codexAuth: ["plan", "key", "session", "enterprise"],
    effort: ["", "minimal", "low", "medium", "high", "xhigh"]
  };
  for (const [k, choicesForKey] of Object.entries(choices)) {
    if (!(k in raw)) continue;
    const value = text(k);
    if (!choicesForKey.includes(value)) bad(k);
    Object.assign(s, { [k]: value });
  }
  for (const k of ["model", "codexModel", "endpoint", "instructions"] as const) {
    if (k in raw) s[k] = text(k, k === "instructions" ? 1500 : 240);
  }
  if (s.provider !== old.provider || s.endpoint !== old.endpoint) delete s.key;
  for (const k of ["tmdb", "key", "codexKey"] as const) {
    if (raw[k] === "remove") delete s[k];
    else if (raw[k]) {
      s[k] = text(k, 4096);
      if (!/^[\x21-\x7e]+$/.test(s[k])) bad(k);
    }
  }
  if ("fallbackPlan" in raw) s.fallbackPlan = raw.fallbackPlan === true;
  if ("regions" in raw) {
    s.regions = [...new Set(text("regions").toLowerCase().split(/[, ]+/).filter(Boolean))];
    if (!s.regions.length || s.regions.length > 16 || s.regions.some((r) => !/^[a-z]{2}$/.test(r))) bad("regions");
  }
  if ("sources" in raw) {
    s.sources = [
      ...new Set(
        text("sources")
          .toLowerCase()
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean)
      )
    ];
    if (!s.sources.length || s.sources.length > 4 || s.sources.some((n) => !Object.hasOwn(LANGUAGE_CODES, n) || ["all", "users"].includes(n)))
      bad("source languages");
  }
  const limits = {
    context: [2048, 500000],
    output: [512, 64000],
    timeout: [5, 600],
    concurrency: [1, 4],
    tokens: [1000, 100000000],
    dollars: [0, 10000],
    inputRate: [0, 10000],
    outputRate: [0, 10000],
    temperature: [0, 2]
  };
  for (const [k, [min, max]] of Object.entries(limits)) {
    if (!(k in raw)) continue;
    if (k === "temperature" && raw[k] === "") {
      delete s.temperature;
      continue;
    }
    const value = Number(raw[k]);
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (!["dollars", "inputRate", "outputRate", "temperature"].includes(k) && !Number.isInteger(value))
    )
      bad(k);
    Object.assign(s, { [k]: value });
  }
  if (s.context <= s.output + 1024) bad("context size");
  if (s.endpoint || s.backend === "api") endpoint(s);
  if (s.backend === "api") {
    if (!s.key && !["ollama", "custom"].includes(s.provider)) bad("API key (enter again when changing provider or endpoint)");
    if (s.dollars && !(s.inputRate && s.outputRate)) bad("prices for spending limit");
  }
  if (s.backend === "codex" && s.codexAuth === "key") {
    if (!s.codexKey) bad("Codex API key");
    if (s.dollars && !(s.inputRate && s.outputRate)) bad("prices for spending limit");
  }
  if (s.backend !== "api") s.fallbackPlan = false;
  return s;
}

export function publicSettings({ tmdb, key, codexKey, ...s }: Settings) {
  return { ...s, hasTmdb: !!tmdb, hasKey: !!key, hasCodexKey: !!codexKey };
}
