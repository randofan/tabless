import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import type { BrowserHost, ToolInfo, ToolResult } from "@tabless/contracts";
import adapters from "@tabless/adapters/page.txt";
import { connect } from "puppeteer-core/internal/puppeteer-core-browser.js";
type Browser = Awaited<ReturnType<typeof connect>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;
type CDPSession = Awaited<ReturnType<Page["createCDPSession"]>>;

interface Env { TASK: DurableObjectNamespace<BrowserTask>; KITESURF_WS: string }
interface Hidden { page: Page; cdp: CDPSession; tools: Map<string, ToolInfo & { frameId: string }>; waiting: Map<string, (r: ToolResult) => void>; early: Map<string, ToolResult> }

const within = <T>(p: Promise<T>, ms: number, message: string): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(message)), ms); })]).finally(() => clearTimeout(t));
};
const host = (url: string) => { try { return new URL(url).host.replace(/^www\./, ""); } catch { return "The page"; } };

/** Workers look like Node to puppeteer, whose Node socket doesn't run here, so it gets a native one. */
async function transport(url: string) {
  const ws = new WebSocket(url);
  await new Promise<void>((ok, no) => { ws.addEventListener("open", () => ok()); ws.addEventListener("error", () => no(new Error("the connection was refused"))); });
  const t: { onmessage?: (m: string) => void; onclose?: () => void; send(m: string): void; close(): void } = { send: (m) => ws.send(m), close: () => ws.close() };
  ws.addEventListener("message", (e) => t.onmessage?.(String(e.data)));
  ws.addEventListener("close", () => t.onclose?.());
  return t;
}

/** One task's hidden pages, over one CDP connection to local Kitesurf. */
export class BrowserTask extends DurableObject<Env> {
  private browser: Promise<Browser> | null = null;
  private pages = new Map<string, Hidden>();
  private seq = 0;

  private connection() {
    return (this.browser ??= within(transport(this.env.KITESURF_WS).then((t) => connect({ transport: t, defaultViewport: { width: 1280, height: 800 } })), 10_000, "Kitesurf isn't answering").then(
      (b) => { b.on("disconnected", () => { this.browser = null; this.pages.clear(); }); return b; },
      (e) => { this.browser = null; throw new Error(`Kitesurf isn't running: ${e.message}`); },
    ));
  }

  private page(pageId: string) {
    const p = this.pages.get(pageId);
    if (!p) throw new Error("This page is already closed");
    return p;
  }

  async open(taskId: string, url: string) {
    const browser = await this.connection();
    const page = await browser.newPage();
    const cdp = await page.createCDPSession();
    const hidden: Hidden = { page, cdp, tools: new Map(), waiting: new Map(), early: new Map() };
    const on = (event: string, f: (p: any) => void) => (cdp as any).on(event, f);
    on("WebMCP.toolsAdded", (e) => {
      for (const t of e.tools) hidden.tools.set(t.name, { name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnly: t.annotations?.readOnly, consequential: t.annotations?.consequential }, frameId: t.frameId });
    });
    on("WebMCP.toolsRemoved", (e) => { for (const t of e.tools) hidden.tools.delete(t.name); });
    on("WebMCP.toolResponded", (e) => {
      const result = unwrap(e);
      const done = hidden.waiting.get(e.invocationId);
      if (done) done(result); else hidden.early.set(e.invocationId, result);
    });
    await (cdp as any).send("WebMCP.enable");
    // Every hidden page is opened here, so this is the one place tools are added to pages that have none.
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: adapters });
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    } catch (e) {
      await page.close().catch(() => {});
      const why = e instanceof Error ? e.message : String(e);
      throw new Error(why.includes("ERR_ABORTED") ? `${host(url)} refused to open in the hidden browser` : `${host(url)} didn't load: ${why.split(" at http")[0]}`);
    }
    const pageId = `${taskId}/${++this.seq}`;
    this.pages.set(pageId, hidden);
    return { pageId, title: await within(page.title(), 3000, "").catch(() => "") };
  }

  /** Waits briefly: a page may still be registering its tools. */
  async tools(pageId: string): Promise<ToolInfo[]> {
    const h = this.page(pageId);
    for (let i = 0; i < 40 && h.tools.size === 0; i++) await new Promise((r) => setTimeout(r, 100));
    return [...h.tools.values()].map(({ frameId: _, ...t }) => t);
  }

  async call(pageId: string, tool: string, args: unknown): Promise<ToolResult> {
    try {
      const h = this.page(pageId);
      await this.tools(pageId);
      const t = h.tools.get(tool);
      if (!t) return { ok: false, error: `This page has no tool called ${tool}` };
      const { invocationId } = await (h.cdp as any).send("WebMCP.invokeTool", { frameId: t.frameId, toolName: tool, input: args ?? {} });
      const early = h.early.get(invocationId);
      if (early) { h.early.delete(invocationId); return early; }
      return await within(new Promise<ToolResult>((r) => h.waiting.set(invocationId, r)), 40_000, `${tool} took too long`).finally(() => h.waiting.delete(invocationId));
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async thumb(pageId: string): Promise<string | null> {
    const h = this.pages.get(pageId);
    if (!h) return null;
    try {
      const { data } = await within(h.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 60 }), 8000, "slow");
      return `data:image/jpeg;base64,${data}`;
    } catch { return null; }
  }

  async close() {
    const b = await this.browser?.catch(() => null);
    this.browser = null;
    const open = [...this.pages.values()];
    this.pages.clear();
    await within(Promise.all(open.map((h) => h.page.close().catch(() => {}))), 3000, "").catch(() => {});
    await b?.disconnect();
  }
}

/** Our tools answer { ok, result } or { ok, error }; anything else is passed through as the result. */
export function unwrap(e: { status: string; output?: unknown; errorText?: string }): ToolResult {
  if (e.status !== "Completed") return { ok: false, error: e.errorText ?? "The page's tool failed" };
  let o: any = e.output;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch {} }
  const text = o?.content?.[0]?.text;
  if (o && typeof o.ok !== "boolean" && typeof text === "string") { try { o = JSON.parse(text); } catch { o = text; } }
  if (o?.ok === true) return { ok: true, result: o.result };
  if (o?.ok === false) return { ok: false, error: String(o.error) };
  return { ok: true, result: o };
}

export default class BrowserService extends WorkerEntrypoint<Env> implements BrowserHost {
  private task(taskId: string) { return this.env.TASK.get(this.env.TASK.idFromName(taskId)); }
  private of(pageId: string) { return this.task(pageId.slice(0, pageId.lastIndexOf("/"))); }
  async openPage({ taskId, url }: { taskId: string; url: string }) { return this.task(taskId).open(taskId, url); }
  async listTools({ pageId }: { pageId: string }) { return this.of(pageId).tools(pageId) as Promise<ToolInfo[]>; }
  async callTool({ pageId, tool, args }: { pageId: string; tool: string; args: unknown }) { return this.of(pageId).call(pageId, tool, args) as Promise<ToolResult>; }
  async thumbnail({ pageId }: { pageId: string }) { return this.of(pageId).thumb(pageId); }
  async closeTask({ taskId }: { taskId: string }) { await this.task(taskId).close(); }
  async fetch() { return new Response("browser-svc has no public routes", { status: 404 }); }
}
