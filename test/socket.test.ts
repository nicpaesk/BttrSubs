import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { config } from "../src/config.js";
import { createApp } from "../src/app.js";

it.skipIf(process.platform !== "linux")("serves the manifest and protected dashboard through one HTTPS proxy on a Unix socket", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bttr-socket-"));
  const socketPath = join(dir, "test.sock");
  const { listenSocket, publicBaseUrl, adminPassword, cacheDir, configSecret } = config;
  Object.assign(config, {
    listenSocket: socketPath,
    publicBaseUrl: "https://subs.example.com",
    adminPassword: "synthetic-password",
    cacheDir: dir,
    configSecret: "private-synthetic-test-secret-for-tests-only"
  });
  const app = createApp().listen(socketPath);
  const call = (path: string, method = "GET", cookie = "") =>
    new Promise<{ status?: number; cookie: string; text: string }>((resolve, reject) => {
      const req = request({
        socketPath, path, method,
        headers: {
          Host: "subs.example.com", Accept: "application/json", Cookie: cookie,
          "X-Forwarded-For": "203.0.113.20", "Content-Type": "application/x-www-form-urlencoded"
        }
      }, res => {
        let text = "";
        res.on("data", chunk => { text += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, cookie: res.headers["set-cookie"]?.[0] ?? "", text }));
      });
      req.on("error", reject);
      req.end(method === "POST" ? "password=synthetic-password&next=/dashboard" : undefined);
    });
  try {
    await once(app, "listening");
    expect(app.address()).toBe(socketPath);
    expect(JSON.parse((await call("/manifest.json")).text).resources).toContainEqual(expect.objectContaining({ name: "subtitles" }));
    expect((await call("/dashboard")).status).toBe(401);
    const login = await call("/login", "POST");
    expect(login.status).toBe(200);
    expect(login.cookie).toContain("Secure");
    expect(login.cookie).toContain("HttpOnly");
    expect((await call("/dashboard", "GET", login.cookie.split(";")[0])).status).toBe(200);
  } finally {
    app.close();
    Object.assign(config, { listenSocket, publicBaseUrl, adminPassword, cacheDir, configSecret });
    await rm(dir, { recursive: true, force: true });
  }
});
