// A small client for one remote MCP server: open a session, call a tool, read the answer.
export type CallTool = (name: string, args: Record<string, unknown>) => Promise<any>;

/** `refused` means nothing happened on the other side, so it's safe to ask again. */
export class McpError extends Error {
  constructor(message: string, readonly refused: boolean, readonly code = "") { super(message); }
}

interface Options {
  url: string;
  /** The access token. `fresh` asks for a new one, after the server turned the last one down. */
  token(fresh?: boolean): Promise<string>;
  fetch: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}
const PROTOCOL = "2025-06-18";

export function mcpClient(o: Options): CallTool {
  const wait = o.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  let session: Promise<string | null> | null = null, seq = 0;

  async function post(body: object, sessionId: string | null, fresh = false) {
    const token = await o.token(fresh);
    try {
      return await o.fetch(o.url, {
        method: "POST", signal: AbortSignal.timeout(45_000), body: JSON.stringify({ jsonrpc: "2.0", ...body }),
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROTOCOL, ...(sessionId ? { "mcp-session-id": sessionId } : {}) },
      });
    } catch { throw new McpError("Couldn't reach Notion", false); }
  }
  async function open() {
    const hello = { id: ++seq, method: "initialize", params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "Tabless", version: "0.1.0" } } };
    let r = await post(hello, null);
    if (r.status === 401) r = await post(hello, null, true);
    if (!r.ok) throw new McpError(`Notion answered ${r.status}`, true, String(r.status));
    await answer(r, hello.id);
    const id = r.headers.get("mcp-session-id");
    await (await post({ method: "notifications/initialized" }, id)).body?.cancel();
    return id;
  }

  return async (name, args) => {
    let fresh = false;
    for (let tries = 1; ; tries++) {
      session ??= open().catch((e) => { session = null; throw e instanceof McpError ? new McpError(e.message, true, e.code) : e; });
      const id = ++seq, r = await post({ id, method: "tools/call", params: { name, arguments: args } }, await session, fresh);
      fresh = false;
      // Turned away at the door: a stale token, or a session the server has forgotten.
      if ((r.status === 401 || r.status === 404) && tries < 3) { await r.body?.cancel(); fresh = r.status === 401; if (r.status === 404) session = null; continue; }
      if (r.status === 429 && tries < 4) { await r.body?.cancel(); await wait(Math.min(Number(r.headers.get("retry-after")) || 1, 15) * 1000); continue; }
      if (!r.ok) { await r.body?.cancel(); throw new McpError(r.status === 429 ? "Notion is busy. Try again in a minute" : `Notion answered ${r.status}`, r.status < 500, String(r.status)); }
      const result = await answer(r, id);
      if (!result.isError) return result.structuredContent ?? read(result);
      const error = result.structuredContent?.error ?? {};
      if (error.code === "rate_limited") {
        if (tries < 4 && !(error.retry_after_seconds > 15)) { await wait((error.retry_after_seconds || 1) * 1000); continue; }
        throw new McpError("Notion is busy. Try again in a minute", true, error.code);
      }
      throw new McpError("Notion couldn't do that", true, error.code ?? "tool");
    }
  };
}

/** Tools answer with JSON in their first piece of text. */
function read(result: any) {
  const text = result.content?.find((c: any) => c.type === "text")?.text ?? "";
  try { return JSON.parse(text); } catch { return { text }; }
}

/** The reply to one request, sent as plain JSON or as an event in a stream. */
async function answer(r: Response, id: number): Promise<any> {
  const take = (m: any) => {
    if (m?.id !== id) return null;
    if (m.error) throw new McpError("Notion couldn't do that", true, String(m.error.code ?? ""));
    return m.result ?? {};
  };
  const lost = () => new McpError("Notion's answer was cut off", false);
  if (!r.headers.get("content-type")?.includes("text/event-stream")) return take(await r.json().catch(() => { throw lost(); })) ?? {};
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw lost(); });
    rest += value ?? "";
    const events = rest.split(/\r?\n\r?\n/);
    rest = done ? "" : events.pop()!;
    for (const e of events) {
      const data = e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data) continue;
      let m: unknown;
      try { m = JSON.parse(data); } catch { throw lost(); }
      const result = take(m);
      if (result) { void reader.cancel().catch(() => {}); return result; }
    }
    if (done) throw lost();
  }
}
