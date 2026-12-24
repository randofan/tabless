import { DurableObject } from "cloudflare:workers";
import { bookTable, findTables, freshState, setTaken, tableStatus, TABLES_NAME, type TableState } from "./store.ts";

interface Env { STORE: DurableObjectNamespace<TableStore>; ASSETS: Fetcher }

export class TableStore extends DurableObject<Env> {
  private async load() { return (await this.ctx.storage.get<TableState>("state")) ?? freshState(); }
  private save(s: TableState) { return this.ctx.storage.put("state", s); }
  async find(day?: string, people?: number) { return findTables(await this.load(), day, people); }
  async status(id: string) { return tableStatus(await this.load(), id); }
  async book(id: string) { const { state, result } = bookTable(await this.load(), id); await this.save(state); return result; }
  async reset() { await this.save(freshState()); }
  async taken(taken: boolean) { await this.save(setTaken(await this.load(), taken)); }
}

/** This site's own look, on purpose: it isn't part of Tabless. */
const page = ({ tables }: ReturnType<typeof findTables>) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${TABLES_NAME}</title><meta name="viewport" content="width=device-width">
<style>body{margin:0;font:16px Arial,sans-serif;background:#f4f1fa;color:#251b38}header{background:#4b3576;color:#fff;padding:28px 48px;font:30px Georgia,serif}main{padding:32px 48px;max-width:1080px}h1{font:38px Georgia,serif;margin:0 0 20px}li{display:flex;gap:24px;padding:14px 18px;margin-bottom:4px;background:#fff}ul{list-style:none;padding:0}b{width:170px}span{flex:1}</style></head><body>
<header>${TABLES_NAME}</header><main><h1>Tables this week</h1><ul>${tables.map((t) => `<li><b>${t.day} ${t.time}</b><span>${t.name}, ${t.kitchen} in ${t.area}</span><span>Table for ${t.seats}</span><i>${t.booked ? "Booked" : t.spotsLeft ? "Free" : "Taken"}</i></li>`).join("")}</ul></main><script src="/client.js"></script></body></html>`;

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url), store = env.STORE.get(env.STORE.idFromName("tables")), q = url.searchParams;
    // JSON bodies only, so another site open in the browser can't book or reset with a plain form.
    if (req.method === "POST" && !req.headers.get("content-type")?.includes("application/json")) return Response.json({ error: "Send JSON" }, { status: 415 });
    try {
      switch (`${req.method} ${url.pathname}`) {
        case "GET /": return new Response(page(await store.find()), { headers: { "content-type": "text/html; charset=utf-8" } });
        case "GET /api/tables": return Response.json(await store.find(q.get("day") || undefined, Number(q.get("people")) || undefined));
        case "GET /api/status": return Response.json(await store.status(q.get("id") ?? ""));
        case "POST /api/book": return Response.json(await store.book(((await req.json()) as { tableId: string }).tableId));
        case "POST /__reset": await store.reset(); return Response.json({ ok: true });
        case "POST /__open": await store.taken(false); return Response.json({ ok: true });
        case "POST /__fill": await store.taken(true); return Response.json({ ok: true });
      }
    } catch (e) { return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 }); }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
