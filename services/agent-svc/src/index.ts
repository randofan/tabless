import { DurableObject } from "cloudflare:workers";
import { ToAgent, type BrowserHost, type PageChoice, type ToShell, type ToolResult } from "@tabless/contracts";
import { openRouterChat, openRouterSystemOne } from "@tabless/openrouter";
import { CARRIER_NAME, DEFAULT_CHANNEL, MOCK_TRACKING_NUMBER, PICKED_VIDEOS } from "@tabless/fixtures";
import { Agent, type Settings } from "./core.ts";
import { frameFor } from "./frame.ts";
import { mcpClient } from "./mcp.ts";
import { notion } from "./notion.ts";
import { notionSignIn, openRouterSignIn } from "./oauth.ts";
import { papers } from "./sources/papers.ts";
import { youtube } from "./sources/youtube.ts";
import { channelFrom } from "./video.ts";

interface Env {
  SESSION: DurableObjectNamespace<Session>;
  BROWSER: Service & BrowserHost;
  SHELL_ORIGINS: string;
  /** Addresses of the sample sites, by name. */
  SITES: Record<string, string>;
  PLANNER_MODEL: string;
  JEV_MODEL: string;
  OPENROUTER_API_KEY?: string;
  DEMO_TRACKING_NUMBER?: string;
  CARRIER?: string;
  DEMO_VIDEO_ID?: string;
}

/** Workers' fetch has to be called on its own. */
const web: typeof fetch = (...a) => fetch(...a);
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const CONNECT = /^\/connect\/(notion|openrouter)(\/callback)?$/;

export class Session extends DurableObject<Env> {
  private shells = new Set<WebSocket>();
  /** The tab that last asked for something. It hosts the player. */
  private active: WebSocket | null = null;
  private calls = new Map<string, (r: ToolResult) => void>();
  private agent!: Agent;
  /** What was set up on the connections page. It outlives a reset of the demo. */
  private keep = { get: <T>(k: string) => this.ctx.storage.get<T>(`setup.${k}`), put: async (k: string, v: unknown) => { if (v === undefined) await this.ctx.storage.delete(`setup.${k}`); else await this.ctx.storage.put(`setup.${k}`, v); } };
  private signIn = {
    notion: notionSignIn({ keep: this.keep, fetch: web, now: Date.now }),
    openrouter: openRouterSignIn({ keep: this.keep, fetch: web, now: Date.now }),
  };
  /** Off while testing, so nothing is spent. It comes back with the next plain reset or start. */
  private models = true;
  private notion = this.openNotion();
  private openNotion() { return notion(mcpClient({ url: "https://mcp.notion.com/mcp", token: (fresh) => this.signIn.notion.token(fresh), fetch: web })); }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => { this.agent = await this.create(); await this.agent.load(); });
  }

  /** The parts of the agent that depend on what's connected. */
  private async connected() {
    const { env } = this;
    const mine = await this.keep.get<string>("openrouter.key"), key = mine ?? (env.OPENROUTER_API_KEY?.trim() || null);
    const on = await this.signIn.notion.connected(), page = on ? await this.keep.get<PageChoice>("notion.page") : undefined;
    const channel = await this.keep.get<string>("channel"), name = await this.keep.get<string>("channel.name");
    return {
      chat: key && this.models ? openRouterChat({ key, model: env.PLANNER_MODEL }) : null,
      systemOne: key && this.models ? openRouterSystemOne({ key, model: env.JEV_MODEL }) : null,
      reading: page ? this.notion.page(page.id) : null,
      video: { channel: channel ?? `channel/${DEFAULT_CHANNEL.id}`, videoId: channel ? null : env.DEMO_VIDEO_ID?.trim() || null, picks: PICKED_VIDEOS },
      setup: {
        ...this.carrier().setup, model: env.PLANNER_MODEL, problem: null,
        openrouter: mine ? "signed in" as const : key ? "file" as const : null,
        notion: { on, workspace: on ? (await this.keep.get<string>("notion.workspace")) ?? null : null, page: page ? { title: page.title, url: page.url } : null, papers: 0 },
        channel: name ?? (channel ? channel.replace(/^channel\//, "") : DEFAULT_CHANNEL.name),
      },
    };
  }
  private carrier() {
    const { env } = this;
    const tracking = env.DEMO_TRACKING_NUMBER?.trim() || null;
    const ups = tracking !== null && env.CARRIER !== "mock";
    return {
      carrier: ups ? { name: "UPS", url: "https://www.ups.com/track", number: tracking } : { name: CARRIER_NAME, url: env.SITES.carrier!, number: MOCK_TRACKING_NUMBER },
      setup: { tracking: ups, carrier: ups ? "UPS" : CARRIER_NAME },
    };
  }

  private async create() {
    const { env } = this, { storage } = this.ctx;
    return new Agent({
      browser: env.BROWSER,
      ...(await this.connected()),
      store: {
        get: (k) => storage.get(k),
        put: async (k, v) => { if (v === undefined) await storage.delete(k); else await storage.put(k, v); },
        clear: () => storage.deleteAll(),
      },
      send: (m) => this.broadcast(m),
      player: (tool, args) => this.player(tool, args),
      schedule: (at) => storage.setAlarm(at),
      sites: env.SITES,
      poke: async (site, path) => { const r = await fetch(new URL(path, env.SITES[site]), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(`The sample site answered ${r.status}`); },
      frame: (url) => frameFor(url, web),
      carrier: this.carrier().carrier,
      now: () => Date.now(),
      frameMs: 500,
      watchMs: 20_000,
    });
  }

  // ---------- connections ----------
  /** Sends the person to sign in, and takes them back. Either way they end up on the connections page. */
  private async connection(source: "notion" | "openrouter", url: URL): Promise<Response> {
    const home = `${this.env.SHELL_ORIGINS.split(",")[0]}/#connections`, back = url.pathname.endsWith("/callback");
    const go = (to: string) => new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    try {
      if (!back) return go(await this.signIn[source].start(`${url.origin}/connect/${source}/callback`));
      await this.signIn[source].finish(url.searchParams);
      if (source === "notion") {
        this.notion = this.openNotion();
        await this.keep.put("notion.workspace", (await this.notion.workspace()) ?? undefined);
        await this.keep.put("notion.page", undefined);
      }
      this.agent.configure(await this.connected());
    } catch (e) { this.agent.trouble(source, said(e)); }
    return go(home);
  }
  private async settings(m: Extract<ToAgent, { type: Settings }>) {
    switch (m.type) {
      case "notion.pages": {
        const r = await this.notion.search(m.query).then((pages) => ({ pages, problem: pages.length ? null : `No pages match “${m.query}”` }), (e) => ({ pages: [], problem: said(e) }));
        return this.broadcast({ type: "notion.pages", query: m.query, ...r });
      }
      case "notion.page":
        await this.keep.put("notion.page", m.page);
        this.agent.configure(await this.connected());
        return this.agent.use(papers).refresh(true);
      case "notion.refresh": return this.agent.use(papers).refresh(true);
      case "disconnect":
        if (m.source === "notion") { await this.signIn.notion.forget(); await this.keep.put("notion.page", undefined); await this.keep.put("notion.workspace", undefined); }
        else await this.keep.put("openrouter.key", undefined);
        this.agent.configure(await this.connected());
        if (m.source === "notion") await this.agent.use(papers).refresh(true);
        return;
      case "channel": {
        const channel = channelFrom(m.text);
        if (!channel) return this.agent.trouble("youtube", "Paste a channel's link, or its name starting with @");
        if (await this.agent.use(youtube).follow(channel)) { await this.keep.put("channel", channel); await this.keep.put("channel.name", this.agent.use(youtube).channel()); }
      }
    }
  }

  private broadcast(m: ToShell) { const s = JSON.stringify(m); for (const ws of this.shells) { try { ws.send(s); } catch { this.shells.delete(ws); } } }

  private player(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
    const ws = this.active && this.shells.has(this.active) ? this.active : [...this.shells].at(-1);
    if (!ws) return Promise.resolve({ ok: false, error: "The dashboard isn't open" });
    const callId = crypto.randomUUID();
    return new Promise((resolve) => {
      const done = (r: ToolResult) => { clearTimeout(t); this.calls.delete(callId); resolve(r); };
      const t = setTimeout(() => done({ ok: false, error: "The player didn't answer" }), 20_000);
      this.calls.set(callId, done);
      ws.send(JSON.stringify({ type: "tool.call", callId, pageId: "player", tool, args } satisfies ToShell));
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), path = url.pathname, connect = CONNECT.exec(path);
    if (connect) return this.connection(connect[1] as "notion" | "openrouter", url);
    if (path === "/__reset") {
      this.models = url.searchParams.get("models") !== "off";
      await this.ctx.storage.deleteAlarm();
      const setup = await this.ctx.storage.list({ prefix: "setup." });
      await this.ctx.storage.deleteAll();
      for (const [k, v] of setup) await this.ctx.storage.put(k, v);
      this.agent = await this.create();
      this.broadcast(this.agent.snapshot(true));
      this.ctx.waitUntil(this.agent.warm());
      return Response.json({ ok: true });
    }
    if (path === "/warm") { this.ctx.waitUntil(this.agent.warm()); return Response.json({ ok: true }); }
    const pair = new WebSocketPair();
    const ws = pair[1];
    ws.accept();
    ws.send(JSON.stringify(this.agent.snapshot(this.shells.size === 0)));
    this.shells.add(ws);
    ws.addEventListener("message", (e) => {
      let m: ToAgent;
      try { m = ToAgent.parse(JSON.parse(String(e.data))); } catch { return; }
      if (m.type === "tool.result") { this.calls.get(m.callId)?.(m.result as ToolResult); return; }
      this.active = ws;
      const done = m.type === "notion.pages" || m.type === "notion.page" || m.type === "notion.refresh" || m.type === "disconnect" || m.type === "channel" ? this.settings(m) : this.agent.handle(m);
      this.ctx.waitUntil(done.catch((err) => { console.error(err); this.broadcast({ type: "notice", text: "That didn't work. Try again." }); }));
    });
    const gone = () => this.shells.delete(ws);
    ws.addEventListener("close", gone);
    ws.addEventListener("error", gone);
    void this.agent.opened().catch(() => {});
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async alarm() { await this.agent.alarm(); }
}

export default {
  async fetch(req, env): Promise<Response> {
    const { pathname } = new URL(req.url);
    const session = env.SESSION.get(env.SESSION.idFromName("me"));
    if (pathname === "/health") return Response.json({ ok: true });
    // Browsers let any site open a socket to localhost, so only the shell's own origin gets in.
    const origin = req.headers.get("origin");
    if (origin !== null && !env.SHELL_ORIGINS.split(",").includes(origin)) return new Response("Only the Tabless shell can connect", { status: 403 });
    if (pathname === "/session") {
      if (req.headers.get("upgrade") !== "websocket" || origin === null) return new Response("Connect with a WebSocket from the shell", { status: 426 });
      return session.fetch(req);
    }
    if (req.method === "GET" && CONNECT.test(pathname)) {
      const url = new URL(req.url), from = req.headers.get("sec-fetch-site");
      // Another site can't start a sign-in here, or reach this under a name of its own.
      if (!["localhost", "127.0.0.1"].includes(url.hostname) || (from === "cross-site" && !pathname.endsWith("/callback"))) return new Response("Start from the connections page", { status: 403 });
      return session.fetch(req);
    }
    if (req.method === "POST" && (pathname === "/__reset" || pathname === "/warm")) return session.fetch(req);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
