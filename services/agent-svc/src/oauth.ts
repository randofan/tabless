// Signing in to Notion and OpenRouter from this computer. Both use PKCE, so there is no secret to ship or paste.
export interface Keep { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> }
interface Started { state: string; verifier: string; redirect: string; clientId: string; at: number }
interface Grant { clientId: string; access: string; refresh: string | null; until: number }

const NOTION = { issuer: "https://mcp.notion.com", resource: "https://mcp.notion.com/mcp", authorize: "https://mcp.notion.com/authorize", token: "https://mcp.notion.com/token", register: "https://mcp.notion.com/register" };
const OPENROUTER = { authorize: "https://openrouter.ai/auth", keys: "https://openrouter.ai/api/v1/auth/keys" };
/** How long a sign-in can take before it has to be started again. */
const PATIENCE = 10 * 60_000;

const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const random = () => url64(crypto.getRandomValues(new Uint8Array(32)));
const challenge = async (verifier: string) => url64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
const link = (base: string, q: Record<string, string>) => `${base}?${new URLSearchParams(q)}`;

/** Remembers a sign-in while the person is away at the other site, and checks that what comes back belongs to it. */
async function begin(keep: Keep, key: string, now: number, redirect: string, clientId = "") {
  const s: Started = { state: random(), verifier: random(), redirect, clientId, at: now };
  await keep.put(key, s);
  return { ...s, challenge: await challenge(s.verifier) };
}
async function finish(keep: Keep, key: string, now: number, back: URLSearchParams, who: string) {
  const s = await keep.get<Started>(key);
  if (back.get("error") && s?.state === back.get("state")) { await keep.put(key, undefined); throw new Error(`${who} wasn't connected`); }
  if (!s || s.state !== back.get("state") || now - s.at > PATIENCE) throw new Error(`That sign-in is out of date. Press Connect again`);
  await keep.put(key, undefined);
  const code = back.get("code");
  if (!code) throw new Error(`${who} wasn't connected`);
  return { ...s, code };
}

export function notionSignIn(o: { keep: Keep; fetch: typeof fetch; now: () => number }) {
  const { keep } = o;
  let refreshing: Promise<string> | null = null;
  const exchange = async (body: Record<string, string>) => {
    const r = await o.fetch(NOTION.token, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams({ ...body, resource: NOTION.resource }).toString() });
    return { ok: r.ok, status: r.status, body: (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string } };
  };
  const save = async (clientId: string, t: { access_token?: string; refresh_token?: string; expires_in?: number }, old: string | null) => {
    const g: Grant = { clientId, access: t.access_token!, refresh: t.refresh_token ?? old, until: o.now() + (t.expires_in ?? 3600) * 1000 };
    await keep.put("notion.grant", g);
    return g.access;
  };
  async function renew(g: Grant) {
    if (!g.refresh) throw new Error(AGAIN);
    const r = await exchange({ grant_type: "refresh_token", refresh_token: g.refresh, client_id: g.clientId });
    if (r.ok && r.body.access_token) return save(g.clientId, r.body, g.refresh);
    if (r.body.error === "invalid_grant" || r.status === 401) { await keep.put("notion.grant", undefined); throw new Error(AGAIN); }
    throw new Error("Couldn't reach Notion");
  }
  return {
    /** Where to send the person. Tabless introduces itself to Notion once, and keeps the name it was given. */
    async start(redirect: string) {
      let client = await keep.get<{ clientId: string; redirect: string }>("notion.client");
      if (client?.redirect !== redirect) {
        const r = await o.fetch(NOTION.register, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Tabless", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) });
        const { client_id } = (await r.json().catch(() => ({}))) as { client_id?: string };
        if (!r.ok || !client_id) throw new Error(`Notion wouldn't start a sign-in (${r.status})`);
        client = { clientId: client_id, redirect };
        await keep.put("notion.client", client);
      }
      const s = await begin(keep, "notion.started", o.now(), redirect, client.clientId);
      return link(NOTION.authorize, { response_type: "code", client_id: client.clientId, redirect_uri: redirect, resource: NOTION.resource, scope: "default", state: s.state, code_challenge: s.challenge, code_challenge_method: "S256", prompt: "consent" });
    },
    async finish(back: URLSearchParams) {
      const s = await finish(keep, "notion.started", o.now(), back, "Notion");
      if (back.has("iss") && back.get("iss") !== NOTION.issuer) throw new Error("That sign-in didn't come from Notion");
      const r = await exchange({ grant_type: "authorization_code", code: s.code, code_verifier: s.verifier, client_id: s.clientId, redirect_uri: s.redirect });
      if (!r.ok || !r.body.access_token) throw new Error(`Notion didn't finish the sign-in (${r.status})`);
      await save(s.clientId, r.body, null);
    },
    connected: async () => !!(await keep.get<Grant>("notion.grant")),
    /** Renewals go one at a time: Notion ends the connection if an old refresh token is used again. */
    async token(fresh = false) {
      const g = await keep.get<Grant>("notion.grant");
      if (!g) throw new Error(AGAIN);
      if (!fresh && g.until - o.now() > 60_000) return g.access;
      return (refreshing ??= renew(g).finally(() => { refreshing = null; }));
    },
    async forget() {
      const g = await keep.get<Grant>("notion.grant");
      await keep.put("notion.grant", undefined);
      if (g) await o.fetch(NOTION.token, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: g.refresh ?? g.access, client_id: g.clientId }).toString() }).then((r) => r.body?.cancel()).catch(() => {});
    },
  };
}
export const AGAIN = "Notion needs you to connect again";

export function openRouterSignIn(o: { keep: Keep; fetch: typeof fetch; now: () => number }) {
  return {
    async start(redirect: string) {
      const s = await begin(o.keep, "openrouter.started", o.now(), redirect);
      return link(OPENROUTER.authorize, { callback_url: redirect, code_challenge: s.challenge, code_challenge_method: "S256", key_label: "Tabless", limit: "5", state: s.state });
    },
    async finish(back: URLSearchParams) {
      const s = await finish(o.keep, "openrouter.started", o.now(), back, "OpenRouter");
      const r = await o.fetch(OPENROUTER.keys, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ code: s.code, code_verifier: s.verifier, code_challenge_method: "S256" }) });
      const { key } = (await r.json().catch(() => ({}))) as { key?: string };
      if (!r.ok || !key) throw new Error(`OpenRouter didn't finish the sign-in (${r.status})`);
      await o.keep.put("openrouter.key", key);
    },
  };
}
