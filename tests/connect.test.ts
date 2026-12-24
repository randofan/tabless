import { describe, expect, it } from "vitest";
import { mcpClient } from "../services/agent-svc/src/mcp.ts";
import { notionSignIn, openRouterSignIn } from "../services/agent-svc/src/oauth.ts";
import { frameFor } from "../services/agent-svc/src/frame.ts";

const store = () => { const db = new Map<string, unknown>(); return { db, keep: { get: async (k: string) => structuredClone(db.get(k)) as never, put: async (k: string, v: unknown) => { if (v === undefined) db.delete(k); else db.set(k, structuredClone(v)); } } }; };
const back = "http://localhost:8790/connect/notion/callback";

/** Notion's sign-in server: it checks the PKCE proof, and ends the connection if an old refresh token comes back. */
function server() {
  const s = { registered: 0, refreshes: 0, challenge: "", current: "r0", dead: false, clock: 1_000_000 };
  const f = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/register")) { s.registered++; expect(JSON.parse(String(init.body))).toMatchObject({ redirect_uris: [back], token_endpoint_auth_method: "none" }); return Response.json({ client_id: "client" }, { status: 201 }); }
    const b = new URLSearchParams(String(init.body));
    if (b.has("token")) { s.dead = true; return new Response(null); }
    if (b.get("grant_type") === "authorization_code") {
      const proof = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(b.get("code_verifier")!))).toString("base64url");
      return b.get("code") === "good" && proof === s.challenge ? Response.json({ access_token: "a0", refresh_token: "r0", expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    s.refreshes++;
    if (s.dead || b.get("refresh_token") !== s.current) { s.dead = true; return Response.json({ error: "invalid_grant" }, { status: 400 }); }
    s.current = `r${s.refreshes}`;
    return Response.json({ access_token: `a${s.refreshes}`, refresh_token: s.current, expires_in: 3600 });
  }) as typeof fetch;
  return { s, f };
}
async function signedIn() {
  const { s, f } = server(), { db, keep } = store(), auth = notionSignIn({ keep, fetch: f, now: () => s.clock });
  const begin = async () => { const u = new URL(await auth.start(back)); s.challenge = u.searchParams.get("code_challenge")!; return u.searchParams; };
  const q = await begin();
  return { s, db, auth, begin, q, finish: (o: Record<string, string> = {}) => auth.finish(new URLSearchParams({ code: "good", state: q.get("state")!, ...o })) };
}

describe("signing in to Notion", () => {
  it("proves who started it, and registers once", async () => {
    const t = await signedIn();
    expect(Object.fromEntries(t.q)).toMatchObject({ response_type: "code", client_id: "client", redirect_uri: back, resource: "https://mcp.notion.com/mcp", code_challenge_method: "S256" });
    await t.finish({ iss: "https://mcp.notion.com" });
    expect(await t.auth.token()).toBe("a0");
    await t.begin();
    expect(t.s.registered).toBe(1);
  });
  it("turns away answers it didn't ask for, and ones used twice or too late", async () => {
    const t = await signedIn();
    await expect(t.finish({ state: "other" })).rejects.toThrow("out of date");
    await expect(t.finish({ iss: "https://evil.com" })).rejects.toThrow("didn't come from Notion");
    await expect(t.finish()).rejects.toThrow("out of date");
    const u = await signedIn(); u.s.clock += 11 * 60_000;
    await expect(u.finish()).rejects.toThrow("out of date");
    const v = await signedIn();
    await expect(v.finish({ error: "access_denied" })).rejects.toThrow("wasn't connected");
    expect(await v.auth.connected()).toBe(false);
  });
  it("renews once however many ask at the same time, and never reuses an old token", async () => {
    const t = await signedIn(); await t.finish();
    t.s.clock += 3600_000;
    expect(await Promise.all([t.auth.token(), t.auth.token(), t.auth.token(true)])).toEqual(["a1", "a1", "a1"]);
    t.s.clock += 3600_000;
    expect(await t.auth.token()).toBe("a2");
    expect([t.s.refreshes, t.s.dead]).toEqual([2, false]);
  });
  it("asks to connect again once Notion has ended it, and forgets everything on disconnect", async () => {
    const t = await signedIn(); await t.finish();
    t.s.dead = true; t.s.clock += 3600_000;
    await expect(t.auth.token()).rejects.toThrow("connect again");
    expect(await t.auth.connected()).toBe(false);
    const u = await signedIn(); await u.finish(); await u.auth.forget();
    expect(u.s.dead).toBe(true);
    expect([...u.db.keys()]).toEqual(["notion.client"]);
  });
});

it("signs in to OpenRouter for a key of its own", async () => {
  const { db, keep } = store();
  const auth = openRouterSignIn({ keep, now: () => 0, fetch: (async (_: string, i: RequestInit) => (JSON.parse(String(i.body)).code === "good" ? Response.json({ key: "sk" }) : new Response(null, { status: 403 }))) as typeof fetch });
  const go = async (code: string) => auth.finish(new URLSearchParams({ code, state: new URL(await auth.start("http://localhost:8790/connect/openrouter/callback")).searchParams.get("state")! }));
  await expect(go("bad")).rejects.toThrow("403");
  await go("good");
  expect(db.get("openrouter.key")).toBe("sk");
});

describe("talking to an MCP server", () => {
  /** Answers each tool call with the next of these. */
  function mcp(answers: ((id: number) => Response)[]) {
    const seen: string[] = [], tokens: string[] = []; let sessions = 0;
    const call = mcpClient({ url: "https://m.test/mcp", wait: async () => {}, token: async (fresh) => { if (fresh) tokens.push("fresh"); return "t"; }, fetch: (async (_: string, i: RequestInit) => {
      const m = JSON.parse(String(i.body)); seen.push(m.method);
      if (m.method === "initialize") return Response.json({ jsonrpc: "2.0", id: m.id, result: {} }, { headers: { "mcp-session-id": `s${++sessions}` } });
      expect(new Headers(i.headers).get("mcp-session-id")).toBe(`s${sessions}`);
      return m.method === "tools/call" ? answers.shift()!(m.id) : new Response(null, { status: 202 });
    }) as typeof fetch });
    return { call, seen, tokens, calls: () => seen.filter((m) => m === "tools/call").length };
  }
  const ok = (id: number) => Response.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: '{"a":1}' }] } });
  const status = (n: number) => () => new Response(null, { status: n });
  const refused = (code: string) => (id: number) => Response.json({ jsonrpc: "2.0", id, result: { isError: true, content: [], structuredContent: { error: { code, retry_after_seconds: 1 } } } });

  it("opens one session, and reads plain answers and streams", async () => {
    const stream = (id: number) => new Response(`event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: {"jsonrpc":"2.0","id":${id},"result":{"structuredContent":{"b":2}}}\n\n`, { headers: { "content-type": "text/event-stream" } });
    const m = mcp([ok, stream]);
    expect([await m.call("x", {}), await m.call("x", {})]).toEqual([{ a: 1 }, { b: 2 }]);
    expect(m.seen).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call"]);
  });
  it("renews a stale token, reopens a lost session, and waits when it's busy", async () => {
    const m = mcp([status(401), status(404), ok, refused("rate_limited"), ok]);
    expect(await m.call("x", {})).toEqual({ a: 1 });
    expect(m.tokens).toEqual(["fresh"]);
    expect(m.seen.filter((x) => x === "initialize")).toHaveLength(2);
    expect(await m.call("x", {})).toEqual({ a: 1 });
  });
  it("tells a refusal from an answer that got lost, and never repeats a lost one", async () => {
    const cut = () => new Response("data: {", { headers: { "content-type": "text/event-stream" } });
    const m = mcp([refused("validation_error"), status(502), cut]);
    await expect(m.call("x", {})).rejects.toMatchObject({ refused: true, code: "validation_error" });
    await expect(m.call("x", {})).rejects.toMatchObject({ refused: false });
    await expect(m.call("x", {})).rejects.toMatchObject({ refused: false });
    expect(m.calls()).toBe(3);
  });
});

describe("showing a paper beside its notes", () => {
  const asked: string[] = [];
  const site = (headers: Record<string, string>, status = 200) => (async (u: string) => { asked.push(u); return new Response(null, { status, headers }); }) as unknown as typeof fetch;
  it.each([[{}, true], [{ "x-frame-options": "SAMEORIGIN" }, false], [{ "content-security-policy": "default-src *; frame-ancestors 'self'" }, false], [{ "content-security-policy": "frame-ancestors *", "x-frame-options": "DENY" }, true], [{ "content-disposition": "attachment" }, false]])("goes by what the site says: %o", async (h, shows) => {
    expect(await frameFor("https://a.org/x.pdf", site(h as Record<string, string>))).toBe(shows ? "https://a.org/x.pdf" : null);
  });
  it("uses addresses that open in place", async () => {
    for (const u of ["abs/1706.03762", "pdf/1706.03762.pdf"]) expect(await frameFor(`https://arxiv.org/${u}`, site({}))).toBe("https://arxiv.org/html/1706.03762");
    // Older papers have no HTML version.
    const old = (async (u: string) => new Response(null, { status: u.includes("/html/") ? 404 : 200 })) as typeof fetch;
    expect(await frameFor("https://arxiv.org/abs/1706.03762", old)).toBe("https://arxiv.org/pdf/1706.03762");
    expect(await frameFor("https://github.com/o/r/blob/main/a/b.pdf", site({}))).toBe("https://cdn.jsdelivr.net/gh/o/r@main/a/b.pdf");
  });
  it("never asks this computer or its network, even when a site sends it there", async () => {
    asked.length = 0;
    for (const u of ["http://localhost:8790/", "http://127.0.0.1/", "http://[::1]/", "http://router.lan/", "http://10.0.0.1/a.pdf", "file:///etc/hosts"]) expect(await frameFor(u, site({}))).toBeNull();
    expect(asked).toEqual([]);
    expect(await frameFor("https://a.org/", site({ location: "http://127.0.0.1/x" }, 302))).toBeNull();
    expect(asked).toEqual(["https://a.org/"]);
  });
});
