import { DurableObject } from "cloudflare:workers";
import { bookClass, classStatus, fillSpot, freshState, listClasses, openSpot, tick, type StudioState } from "./store.ts";
import { page } from "./page.ts";

interface Env { STORE: DurableObjectNamespace<StudioStore>; ASSETS: Fetcher }

export class StudioStore extends DurableObject<Env> {
  private async load(): Promise<StudioState> {
    const now = Date.now();
    const saved = await this.ctx.storage.get<StudioState>("state");
    const state = tick(saved ?? freshState(now), now);
    if (state !== saved) await this.ctx.storage.put("state", state);
    return state;
  }
  async list(day?: string) { return listClasses(await this.load(), day); }
  async status(id: string) { return classStatus(await this.load(), id); }
  async book(id: string) {
    const { state, result } = bookClass(await this.load(), id);
    await this.ctx.storage.put("state", state);
    return result;
  }
  async reset() { await this.ctx.storage.put("state", freshState(Date.now())); }
  async fill() { await this.ctx.storage.put("state", fillSpot(await this.load())); }
  async open() { await this.ctx.storage.put("state", openSpot(await this.load())); }
}

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    const store = env.STORE.get(env.STORE.idFromName("studio"));
    // JSON bodies only, so another site open in the browser can't book or reset with a plain form.
    if (req.method === "POST" && !req.headers.get("content-type")?.includes("application/json")) return Response.json({ error: "Send JSON" }, { status: 415 });
    try {
      switch (`${req.method} ${url.pathname}`) {
        case "GET /": return new Response(page(await store.list()), { headers: { "content-type": "text/html; charset=utf-8" } });
        case "GET /api/classes": return Response.json(await store.list(url.searchParams.get("day") ?? undefined));
        case "GET /api/status": return Response.json(await store.status(url.searchParams.get("id") ?? ""));
        case "POST /api/book": return Response.json(await store.book(((await req.json()) as { classId: string }).classId));
        case "POST /__reset": await store.reset(); return Response.json({ ok: true });
        case "POST /__fill": await store.fill(); return Response.json({ ok: true });
        case "POST /__open": await store.open(); return Response.json({ ok: true });
      }
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
