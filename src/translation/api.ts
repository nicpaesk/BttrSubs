import { readCapped } from "../net.js";
import { endpoint, type Settings } from "./settings.js";
import { Problem } from "./store.js";

export interface Input {
  instructions: string;
  data: string;
}
export interface Answer {
  text: string;
  input?: number;
  output?: number;
  cost?: number;
}
export const schema = {
  type: "object",
  additionalProperties: false,
  required: ["cues"],
  properties: {
    cues: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text"],
        properties: { id: { type: "integer" }, text: { type: "string" } }
      }
    }
  }
};
export class Retryable extends Problem {}
export async function api(s: Settings, signal: AbortSignal, input?: Input): Promise<Answer> {
  const base = endpoint(s);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const claude = s.provider === "anthropic",
    gemini = s.provider === "gemini";
  if (claude) {
    headers["anthropic-version"] = "2023-06-01";
    headers["x-api-key"] = s.key!;
  } else if (gemini) headers["x-goog-api-key"] = s.key!;
  else if (s.key) headers.Authorization = "Bearer " + s.key;
  let path = "/models",
    payload;
  if (input) {
    if (!s.model) throw new Problem("Select an API model first");
    const { instructions, data } = input;
    const temperature = s.temperature;
    if (claude) {
      path = "/messages";
      payload = { model: s.model, max_tokens: s.output, temperature, system: instructions, messages: [{ role: "user", content: data }] };
    } else if (gemini) {
      if (!/^[\w.-]+$/.test(s.model)) throw new Problem("Invalid Gemini model");
      path = "/models/" + s.model + ":generateContent";
      payload = {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ role: "user", parts: [{ text: data }] }],
        generationConfig: { temperature, maxOutputTokens: s.output, responseMimeType: "application/json", responseJsonSchema: schema }
      };
    } else {
      path = "/chat/completions";
      payload = {
        model: s.model,
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: data }
        ],
        ...(s.provider === "openai" ? { max_completion_tokens: s.output } : { max_tokens: s.output }),
        ...(s.effort && ["openai", "openrouter", "deepseek"].includes(s.provider) ? { reasoning_effort: s.effort } : { temperature }),
        ...(s.provider === "custom" ? {} : { response_format: { type: "json_object" } })
      };
    }
  }
  const response = await fetch(base + path, {
    signal,
    method: input ? "POST" : "GET",
    headers,
    redirect: "error",
    body: payload && JSON.stringify(payload)
  });
  if (response.status === 429 || response.status >= 500) throw new Retryable("Provider rate limit or unavailable (" + response.status + ")");
  if (!response.ok) throw new Problem("Provider refused the request (" + response.status + "). Check model, access, settings and quota.");
  const json = JSON.parse((await readCapped(response, 2_000_000)).toString());
  if (!input) {
    const models = (gemini ? json.models : json.data) ?? [];
    return {
      text: models
        .map((m: { name: string; id: string }) => (gemini ? m.name.replace(/^models\//, "") : m.id))
        .slice(0, 2000)
        .join("\n")
    };
  }
  const usage = gemini ? json.usageMetadata : json.usage;
  const text = claude
    ? json.content?.find((p: { type: string }) => p.type === "text")?.text
    : gemini
      ? json.candidates?.[0]?.content?.parts
          ?.filter((p: { thought?: boolean }) => !p.thought)
          .map((p: { text: string }) => p.text)
          .join("")
      : json.choices?.[0]?.message?.content;
  return {
    text: typeof text === "string" ? text : "",
    input: usage?.input_tokens ?? usage?.prompt_tokens ?? usage?.promptTokenCount,
    output:
      usage?.output_tokens ??
      usage?.completion_tokens ??
      (usage?.totalTokenCount != null ? usage.totalTokenCount - usage.promptTokenCount : undefined),
    cost: s.provider === "openrouter" ? usage?.cost : undefined
  };
}
