import { assrt } from "./assrt.js";
import { subtis } from "./subtis.js";
import { subf2m } from "./subf2m.js";
import { pipocas } from "./pipocas.js";
import { legendei } from "./legendei.js";
import { legendasnet } from "./legendasnet.js";
import { subtitulamos } from "./subtitulamos.js";
import { moviesubtitles } from "./moviesubtitles.js";
import { soustitres } from "./soustitres.js";
import { argenteam } from "./argenteam.js";
import { jimaku } from "./jimaku.js";
import { scs } from "./scs.js";
import { titlovi } from "./titlovi.js";
import { subsro } from "./subsro.js";
import { altyazidb } from "./altyazidb.js";
import { napisy24 } from "./napisy24.js";
import { betaseries } from "./betaseries.js";
import { tvsubtitles } from "./tvsubtitles.js";
import { titrari } from "./titrari.js";
import { subsynchro } from "./subsynchro.js";
import { subdivx } from "./subdivx.js";
import { yify } from "./yify.js";
import { randomBytes } from "node:crypto";
import { cacheGet, clearScope, privateRef, scopeOf } from "./storage.js";
export { cacheGet, cachePut, privateRef, scopeOf, vault, workingDir, syncDir } from "./storage.js";
import { publicHttpsUrl } from "../net.js";
import { load, save, Problem } from "../translation/store.js";
import { hdbits } from "./hdbits.js";
import { unit3d } from "./unit3d.js";
import { TrackerError, type Account, type Provider } from "./model.js";
import { sessionFor } from "./client.js";

export const providers = [
  hdbits,
  unit3d,
  yify,
  titrari,
  subsynchro,
  subdivx,
  jimaku,
  scs,
  titlovi,
  subsro,
  altyazidb,
  napisy24,
  betaseries,
  tvsubtitles,
  moviesubtitles,
  soustitres,
  argenteam,
  legendasnet,
  legendei,
  subtitulamos,
  subtis,
  subf2m,
  pipocas,
  assrt
];
export function approvedSites() {
  return (process.env.TRACKER_UNIT3D_ORIGINS ?? "")
    .split(",")
    .map((x) => x.trim().replace(/\/$/, ""))
    .filter((x) => !!x && publicHttpsUrl(x)?.origin === x && !new URL(x).port);
}
export const accounts = (owner: string) => load<Account[]>(owner, "tracker-accounts") ?? [];
export function activeAccounts(owner: string) {
  return accounts(owner).filter(
    (a) => a.enabled && providers.some((p) => p.id === a.id && (p.origin ? a.origin === p.origin : approvedSites().includes(a.origin)))
  );
}

export function parseAccount(p: Provider, v: Record<string, unknown>, old?: Account): Account {
  if (!v || typeof v !== "object") throw new Problem("Invalid configuration");
  const origin = p.origin || String(v.origin ?? "");
  if (!p.origin && !approvedSites().includes(origin)) throw new Problem("Site must be approved in TRACKER_UNIT3D_ORIGINS.");
  const credentials: Record<string, string> = {};
  for (const [k, label] of Object.entries(p.fields)) {
    const field = v[k];
    if (field && typeof field !== "string") throw new Problem("Invalid credential");
    const value = typeof field === "string" && field ? field : old?.origin === origin ? (old.credentials[k] ?? "") : "";
    if (!value && !label.includes("optional")) throw new Problem("Missing " + label);
    if (/[\x00-\x1f\x7f]/.test(value) || value.length > 8192) throw new Problem("Invalid credential");
    credentials[k] = value;
  }
  p.validate?.(credentials);
  const enabled = v.enabled === true;
  const priority = Number(v.priority ?? 0);
  if (!Number.isInteger(priority) || Math.abs(priority) > 10) throw new Problem("Priority must be between −10 and 10.");
  if (enabled && v.permission !== true) throw new Problem("Confirm authorization for subtitle access and automation.");
  const retain = v.retain === true;
  if (v.ai && !retain) throw new Problem("AI needs permission for private caching and derivative translations.");
  return { id: p.id, scope: randomBytes(12).toString("hex"), enabled, priority, credentials, origin, retain, ai: v.ai === true };
}

export type Ticket = { path: string; language: string; season?: number; episode?: number; absolute?: number; pack?: boolean };
export function access(owner: string, ref: string, ai = false) {
  const a = privateRef(ref) && activeAccounts(owner).find((a) => a.scope === scopeOf(ref));
  if (!a || (ai && !(a.ai && a.retain))) throw new TrackerError("missing");
  const ticket = cacheGet<Ticket>(a, ref);
  if (!ticket) throw new TrackerError("missing");
  const session = sessionFor(a.scope);
  if (!session.checked || !session.expires || session.expires <= Date.now()) throw new TrackerError("auth");
  return { a, ticket };
}
export function permitted(owner: string, ref: string, ai = false) {
  try {
    access(owner, ref, ai);
    return true;
  } catch {
    return false;
  }
}

export function replace(owner: string, id: string, next?: Account) {
  const all = accounts(owner);
  const old = all.find((a) => a.id === id);
  save(owner, "tracker-accounts", [...all.filter((a) => a.id !== id), ...(next ? [next] : [])]);
  if (!old) return;
  const { scope } = old;
  clearScope(owner, scope);
}
