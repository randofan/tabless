// One client for both model kinds on OpenRouter: chat (planning, free text) and System One (Jev).
export type JsonSchema = Record<string, unknown>;
export interface ChatTool { name: string; description: string; parameters: JsonSchema }
export interface ToolCall { id: string; name: string; args: Record<string, unknown> }
export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: unknown[] }
  | { role: "tool"; tool_call_id: string; content: string };
export interface ChatReply { text: string; toolCalls: ToolCall[]; message: ChatMessage }

export interface ChatClient {
  chat(i: { messages: ChatMessage[]; tools?: ChatTool[]; json?: { name: string; schema: JsonSchema }; maxTokens?: number }): Promise<ChatReply>;
}

export type Question =
  | { type: "noul"; instructions: string; criteria?: { true?: string; false?: string } }
  | { type: "choice"; instructions: string; criteria: Record<string, string> };
export interface Answer { value: string | boolean; confidence: number }
export interface SystemOneClient {
  ask<K extends string>(i: { state: unknown; questions: Record<K, Question> }): Promise<Record<K, Answer>>;
}

const BASE = "https://openrouter.ai/api/v1";

export class OpenRouterError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function post(key: string, path: string, body: unknown, timeoutMs: number, f: typeof fetch) {
  for (let attempt = 0; ; attempt++) {
    const res = await f(BASE + path, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return (await res.json()) as any;
    const text = await res.text();
    if (attempt === 0 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }
    let detail = text.slice(0, 200);
    try { detail = JSON.parse(text).error?.message ?? detail; } catch {}
    throw new OpenRouterError(res.status, detail);
  }
}

export function openRouterChat(o: { key: string; model: string; fetch?: typeof fetch }): ChatClient {
  const f = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return {
    async chat({ messages, tools, json, maxTokens = 1500 }) {
      const data = await post(o.key, "/chat/completions", {
        model: o.model,
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        reasoning: { effort: "low", exclude: true },
        ...(tools?.length ? { tools: tools.map((t) => ({ type: "function", function: t })), tool_choice: "auto" } : {}),
        ...(json ? { response_format: { type: "json_schema", json_schema: { name: json.name, strict: true, schema: json.schema } } } : {}),
        provider: { require_parameters: !!json, sort: "throughput" },
      }, 45_000, f);
      const m = data.choices?.[0]?.message;
      if (!m) throw new OpenRouterError(502, "The model returned no answer");
      const toolCalls: ToolCall[] = (m.tool_calls ?? []).map((t: any) => {
        let args = {};
        try { args = JSON.parse(t.function.arguments || "{}"); } catch {}
        return { id: t.id, name: t.function.name, args };
      });
      return { text: m.content ?? "", toolCalls, message: { role: "assistant", content: m.content ?? null, ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}) } };
    },
  };
}

export function openRouterSystemOne(o: { key: string; model: string; fetch?: typeof fetch }): SystemOneClient {
  const f = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return {
    async ask({ state, questions }) {
      const data = await post(o.key, "/systemone", { model: o.model, state, questions }, 12_000, f);
      const out: Record<string, Answer> = {};
      for (const name of Object.keys(questions)) {
        const a = data.answers?.[name];
        if (a?.type === "choice") out[name] = { value: a.choice, confidence: a.probabilities?.[a.choice] ?? a.confidence ?? 0 };
        else if (a?.type === "noul") out[name] = { value: a.noul >= 0.5, confidence: Math.max(a.noul, 1 - a.noul) };
        else throw new OpenRouterError(502, `Jev did not answer "${name}"`);
      }
      return out as Record<keyof typeof questions, Answer>;
    },
  };
}

/** Pulls the first JSON object out of a reply, for models that wrap it in prose or fences. */
export function parseJson<T>(text: string): T {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The model did not return JSON");
  return JSON.parse(text.slice(a, b + 1)) as T;
}
