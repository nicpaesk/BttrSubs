import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";
import { cacheKey, cachePath } from "../cache.js";
import { config } from "../config.js";

// Link names and legacy key tags can collide. Only the full installation capability owns data.
export function ownerOf(prefix: string): string {
  return cacheKey(["private-link", prefix]);
}

function key() {
  if (!config.configSecret || config.configSecret.length < 32) throw new Error("Missing CONFIG_SECRET");
  return createHash("sha256").update("bttr-private-v1\0").update(config.configSecret).digest();
}

function file(owner: string, name: string) {
  return cachePath(owner.startsWith("tracker-data-") ? "trackerData" : "private", cacheKey(owner), cacheKey(name));
}

export function save<T>(owner: string, name: string, value: T): void {
  const path = file(owner, name);
  mkdirSync(cachePath(owner.startsWith("tracker-data-") ? "trackerData" : "private", cacheKey(owner)), { recursive: true, mode: 0o700 });
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(cacheKey([owner, name])));
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  const tmp = path + ".tmp";
  try {
    writeFileSync(tmp, Buffer.concat([nonce, cipher.getAuthTag(), data]), { mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function load<T>(owner: string, name: string): T | undefined {
  let data;
  try {
    data = readFileSync(file(owner, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const cipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  cipher.setAAD(Buffer.from(cacheKey([owner, name])));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
}

export function forget(owner: string, name: string) {
  rmSync(file(owner, name), { force: true });
}

export class Problem extends Error {}
export const message = (e: unknown) => (e instanceof Problem ? e.message : "Request failed. Check connectivity and configuration.");
