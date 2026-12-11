import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, rename, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cachePath } from "../cache.js";
import { planToken } from "./oauth.js";
import { Problem, save } from "./store.js";
import { schema, type Answer, type Input } from "./api.js";
import type { Settings } from "./settings.js";

const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
const binary =
  process.platform === "linux"
    ? resolve("node_modules/@openai/codex-linux-" + process.arch, "vendor", arch + "-unknown-linux-musl/bin/codex")
    : resolve("node_modules/@openai/codex/bin/codex.js");
const disabled = [
  "apps",
  "plugins",
  "hooks",
  "shell_tool",
  "shell_snapshot",
  "unified_exec",
  "view_image",
  "image_generation",
  "multi_agent",
  "multi_agent_v2",
  "skill_mcp_dependency_install",
  "tool_search",
  "mcp_connection_sharing"
];
export const localAuth = (owner: string, s: Settings) => cachePath("codex", owner, s.codexAuth, "auth.json");
export const localMode = (s: Settings) => ["session", "enterprise"].includes(s.codexAuth);
const busy = new Set<string>();

export function codexArgs(managed: boolean) {
  const values = [
    "analytics.enabled=false",
    "feedback.enabled=false",
    'sandbox_mode="read-only"',
    'approval_policy="never"',
    'web_search="disabled"',
    'cli_auth_credentials_store="file"',
    "project_doc_max_bytes=0",
    "tools.update_plan.enabled=false",
    "skills.bundled.enabled=false",
    "skills.include_instructions=false",
    "features.goals=false",
    "tools.experimental_request_user_input.enabled=false",
    ...disabled.map((k) => "features." + k + "=false")
  ];
  if (!managed)
    values.push(
      'model_provider="bttr"',
      'model_providers.bttr.name="BttrSubs"',
      'model_providers.bttr.base_url="https://api.openai.com/v1"',
      'model_providers.bttr.env_key="ACCESS_TOKEN"',
      'model_providers.bttr.wire_api="responses"',
      "model_providers.bttr.requires_openai_auth=false",
      "model_providers.bttr.supports_websockets=false",
      "model_providers.bttr.request_max_retries=0",
      "model_providers.bttr.stream_max_retries=0"
    );
  return ["app-server", "--listen", "stdio://", ...values.flatMap((v) => ["-c", v])];
}

export async function codex(owner: string, s: Settings, signal: AbortSignal, input?: Input): Promise<Answer> {
  const managed = localMode(s);
  const token = s.codexAuth === "plan" ? await planToken(owner) : s.codexAuth === "key" ? s.codexKey : undefined;
  if (!managed && !token) throw new Problem("Missing Codex authorization");
  if (input && !s.codexModel) throw new Problem("Choose a Codex model first");
  if (managed && !existsSync(localAuth(owner, s))) throw new Problem("Set up the dedicated Codex login on this server first");
  signal.throwIfAborted();
  const cwd = await mkdtemp(join(tmpdir(), "bttr-codex-"));
  const home = join(cwd, ".codex");
  const auth = join(home, "auth.json");
  let locked = false;
  try {
    await mkdir(home, { mode: 0o700 });
    if (managed) {
      if (busy.has(owner)) throw new Problem("Codex session is busy");
      busy.add(owner);
      locked = true;
      await copyFile(localAuth(owner, s), auth);
    }
    return await rpc(cwd, home, token, managed, signal, s, input);
  } finally {
    try {
      // The CLI owns this file, including renewal. Never read or parse its credentials.
      if (locked && existsSync(auth) && existsSync(localAuth(owner, s))) {
        const path = localAuth(owner, s);
        await copyFile(auth, path + ".tmp");
        await chmod(path + ".tmp", 0o600);
        await rename(path + ".tmp", path);
      }
    } finally {
      if (locked) busy.delete(owner);
      await rm(cwd, { recursive: true, force: true });
    }
  }

  async function rpc(
    cwd: string,
    home: string,
    token: string | undefined,
    managed: boolean,
    signal: AbortSignal,
    s: Settings,
    input?: Input
  ): Promise<Answer> {
    const child = spawn(binary, codexArgs(managed), {
      cwd,
      shell: false,
      env: { HOME: cwd, CODEX_HOME: home, PATH: "/usr/bin:/bin", LANG: "C.UTF-8", ...(!managed ? { ACCESS_TOKEN: token } : {}) },
      stdio: ["pipe", "pipe", "ignore"]
    });
    const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const stop = () => {
      child.kill("SIGKILL");
    };
    signal.addEventListener("abort", stop, { once: true });
    child.stdin.on("error", () => {});
    const send = (method: string, params: object, id?: number) => child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    const ready = () =>
      input
        ? send(
            "thread/start",
            {
              model: s.codexModel,
              cwd,
              sandbox: "read-only",
              approvalPolicy: "never",
              ephemeral: true,
              baseInstructions: input.instructions,
              developerInstructions: "No tools. Translate only the supplied cues."
            },
            3
          )
        : send("model/list", {}, 5);
    let text = "",
      usage: { input?: number; output?: number } = {};
    const failure = new Problem("Codex unavailable. Check runtime, model, authentication and workspace permissions.");
    try {
      signal.throwIfAborted();
      return await new Promise<Answer>((resolve, reject) => {
        child.once("error", () => reject(failure));
        child.once("close", () => reject(failure));
        let buffer = "",
          size = 0;
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
          size += chunk.length;
          if (size > 8_000_000) return reject(failure);
          buffer += chunk;
          while (buffer.includes("\n")) {
            const end = buffer.indexOf("\n");
            const line = buffer.slice(0, end);
            buffer = buffer.slice(end + 1);
            try {
              const { method, params, id, result, error } = JSON.parse(line);
              if (method && id != null) return reject(new Problem("Codex requested an unsupported operation"));
              if (error && id !== 6) return reject(failure);
              if (id === 1) {
                send("initialized", {});
                if (managed) send("account/read", { refreshToken: false }, 2);
                else ready();
              } else if (id === 2) {
                if (result.account?.type !== "chatgpt")
                  return reject(new Problem("A dedicated ChatGPT or enterprise session is required. API fallback refused."));
                send("account/rateLimits/read", {}, 6);
              } else if (id === 6) {
                const q = result?.rateLimits;
                save(owner, "quota", { usedPercent: q?.primary?.usedPercent ?? null, credits: q?.credits?.balance ?? null, updated: Date.now() });
                if (input && result?.ordinaryUsageAllowed === false) return reject(new Problem("Codex usage unavailable. Check quota."));
                ready();
              } else if (id === 5) resolve({ text: result.data.map((m: { id: string }) => m.id).join("\n") });
              else if (id === 3) {
                if (
                  result.sandbox?.type !== "readOnly" ||
                  result.sandbox.networkAccess ||
                  result.approvalPolicy !== "never" ||
                  result.instructionSources?.length ||
                  result.model !== s.codexModel
                )
                  return reject(new Problem("Codex sandbox or model mismatch"));
                send(
                  "turn/start",
                  {
                    threadId: result.thread.id,
                    input: [{ type: "text", text: input!.data, text_elements: [] }],
                    outputSchema: schema,
                    effort: s.effort || undefined,
                    sandboxPolicy: { type: "readOnly", networkAccess: false },
                    approvalPolicy: "never"
                  },
                  4
                );
              } else if (method === "thread/tokenUsage/updated") {
                const u = params.tokenUsage.total;
                usage = { input: u.inputTokens, output: u.outputTokens };
              } else if (method === "item/started" && !["userMessage", "agentMessage", "reasoning"].includes(params.item.type))
                return reject(new Problem("Codex tool use blocked"));
              else if (method === "item/completed" && params.item.type === "agentMessage") text = params.item.text;
              else if (method === "turn/completed") {
                if (params.turn.status === "completed" && text) resolve({ text, ...usage });
                else
                  reject(
                    /limit|quota|429/i.test(JSON.stringify(params.turn.error)) ? new Problem("Codex usage limit reached. No paid fallback.") : failure
                  );
              }
            } catch {
              return reject(failure);
            }
          }
        });
        send("initialize", { clientInfo: { name: "BttrSubs", title: "BttrSubs", version: "1.6.2" } }, 1);
      });
    } finally {
      signal.removeEventListener("abort", stop);
      stop();
      await closed;
    }
  }
}
