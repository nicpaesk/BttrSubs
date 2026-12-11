// Sign in with ChatGPT for open-source clients. The application owns the
// rotating OAuth grant. Only an access token reaches a plan-mode child.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Request, Response } from "express";
import { load, save, forget, Problem } from "./store.js";

const issuer = "https://auth.openai.com";
const accounts = issuer + "/api/accounts";
const resource = "https://api.openai.com/v1";
const jwks = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"));
const permission = "chatgpt.tokens.use.direct";
const redirect = () => "http://127.0.0.1:" + Number(process.env.CHATGPT_CALLBACK_PORT || 7000) + "/auth/callback";
const random = () => randomBytes(32).toString("base64url");
interface Registration {
  client: string;
  sub: string;
}
interface Grant extends Registration {
  access: string;
  refresh: string;
  id: string;
  scopes: string[];
  expires: number;
}
const pending = new Map<string, { owner: string; verifier: string; nonce: string; until: number; returning?: Registration }>();
const renewing = new Map<string, Promise<string>>();

export function authorize(owner: string) {
  for (const [k, v] of pending) if (v.owner === owner || v.until < Date.now()) pending.delete(k);
  let host = load<string>("installation", "host");
  if (!host) save("installation", "host", (host = "urn:uuid:" + randomUUID()));
  const returning = load<Registration>(owner, "registration");
  const state = random(),
    verifier = random(),
    nonce = random();
  pending.set(state, { owner, verifier, nonce, returning, until: Date.now() + 600000 });
  const params = new URLSearchParams({
    ...(returning ? { client_id: returning.client } : { client_id: "dynamic_agent_client", agent_name_hint: "BttrSubs" }),
    ext_agent_host_id: host,
    state,
    nonce,
    redirect_uri: redirect(),
    response_type: "code",
    scope: "openid profile email offline_access resource.invoke " + permission,
    resource,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url")
  });
  return accounts + "/authorize?" + params;
}

async function exchange(params: Record<string, string>, prior?: Grant) {
  const response = await fetch(accounts + "/oauth/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ ...params, resource })
  });
  if (!response.ok) throw new Problem("ChatGPT authorization expired or declined. Sign in again.");
  const data = await response.json();
  const scopes = data.scope?.split(" ") ?? prior?.scopes ?? [];
  if (!scopes.includes(permission)) throw new Problem("ChatGPT plan usage was not granted for this account.");
  if (!data.access_token || !data.refresh_token || !(data.expires_in > 0)) throw new Problem("Incomplete ChatGPT grant");
  return {
    access: data.access_token,
    refresh: data.refresh_token,
    id: data.id_token ?? prior?.id,
    expires: Date.now() + data.expires_in * 1000,
    scopes
  };
}

export async function callback(req: Request, res: Response) {
  res
    .set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" })
    .type("text");
  const { state, code, error, client_id } = req.query;
  const attempt = typeof state === "string" && pending.get(state);
  if (!attempt || attempt.until < Date.now() || req.get("host") !== new URL(redirect()).host) {
    res.status(400).send("Invalid or expired request. Restart sign-in from BttrSubs.");
    return;
  }
  pending.delete(String(state));
  const { owner, returning, nonce, verifier } = attempt;
  try {
    const client = client_id ?? returning?.client;
    if (
      error ||
      typeof code !== "string" ||
      typeof client !== "string" ||
      !client ||
      client === "dynamic_agent_client" ||
      (returning && returning.client !== client)
    )
      throw new Problem("Registration declined or mismatched");
    const grant = await exchange({ grant_type: "authorization_code", code, client_id: client, code_verifier: verifier, redirect_uri: redirect() });
    const { payload } = await jwtVerify(grant.id, jwks, { issuer, audience: client, requiredClaims: ["exp", "sub"] });
    if (nonce !== payload.nonce || !payload.sub || (returning && returning.sub !== payload.sub)) throw new Problem("Account mismatch");
    const registration = { client, sub: payload.sub };
    save(owner, "registration", registration);
    save(owner, "grant", { ...grant, ...registration });
    res.send("ChatGPT plan authorized. Close this tab and test your model in BttrSubs.");
  } catch (e) {
    res.status(400).send(e instanceof Problem ? e.message : "Could not verify ChatGPT authorization.");
  }
}

export async function planModels(owner: string, signal: AbortSignal) {
  const token = await planToken(owner);
  const response = await fetch(resource + "/models", { signal, redirect: "error", headers: { Authorization: "Bearer " + token } });
  if (!response.ok) throw new Problem("ChatGPT model list unavailable. Check plan access and workspace restrictions.");
  const { models } = await response.json();
  return {
    text: models
      .filter((m: { visibility: string }) => m.visibility === "list")
      .map((m: { slug: string }) => m.slug)
      .join("\n")
  };
}

export function planStatus(owner: string) {
  const g = load<Grant>(owner, "grant");
  if (!g) return "Signed out";
  const label = createHash("sha256").update(g.client).digest("hex").slice(0, 8);
  return "ChatGPT registration " + label + (g.expires <= Date.now() ? " · Renewal required" : " · Authorized · test to verify model access");
}
export async function planToken(owner: string) {
  const prior = load<Grant>(owner, "grant");
  if (!prior) throw new Problem("Sign in with ChatGPT first");
  if (prior.expires > Date.now() + 60000) return prior.access;
  const current = renewing.get(owner);
  if (current) return current;
  const job = exchange({ grant_type: "refresh_token", client_id: prior.client, refresh_token: prior.refresh }, prior)
    .then((next) => {
      if (load<Grant>(owner, "grant")?.refresh !== prior.refresh) throw new Problem("Session changed");
      save(owner, "grant", { ...prior, ...next });
      return next.access as string;
    })
    .finally(() => renewing.delete(owner));
  renewing.set(owner, job);
  return job;
}

export async function signOut(owner: string) {
  for (const [k, v] of pending) if (v.owner === owner) pending.delete(k);
  await renewing.get(owner)?.catch(() => {});
  const g = load<Grant>(owner, "grant");
  forget(owner, "grant");
  if (!g) return;
  const response = await fetch(accounts + "/oauth/revoke", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ token: g.refresh, token_type_hint: "refresh_token", client_id: g.client })
  }).catch(() => undefined);
  if (!response?.ok) throw new Problem("Disconnected locally. Revoke the grant in ChatGPT Settings.");
}
