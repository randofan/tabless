import type { BrowserHost, ToShell } from "@tabless/contracts";
import { youtube } from "../services/agent-svc/src/sources/youtube.ts";
import { pilates } from "../services/agent-svc/src/sources/pilates.ts";
import { papers } from "../services/agent-svc/src/sources/papers.ts";
import { bookTable, findTables, freshState as freshTables, setTaken, tableStatus, type TableState } from "../sites/tables/src/store.ts";
import { mockParcel } from "@tabless/fixtures";
import { Agent, type Deps } from "../services/agent-svc/src/core.ts";
import { bookClass, classStatus, freshState, listClasses, fillSpot, openSpot, type StudioState } from "../sites/studio/src/store.ts";

export const { number: _n, ...parcel } = mockParcel;
export const video = { videoId: "abcdefghijk", title: "Phone review", channel: "Marques", description: "", duration: 720, chapters: [{ title: "Intro", seconds: 0 }, { title: "Full review", seconds: 300 }] };

export function fakeBrowser() {
  const s = { tables: freshTables() as TableState, studio: freshState(0) as StudioState, calls: [] as string[], open: new Set<string>(), fail: null as string | null, chapters: [] as { title: string; seconds: number }[][], parcel: parcel as Omit<typeof mockParcel, "number">, videos: [{ videoId: "newestvideo", title: "Newest" }, { videoId: "oldervideo1", title: "Older" }] };
  let n = 0;
  const urls = new Map<string, string>();
  const host: BrowserHost = {
    async openPage({ taskId, url }) { if (s.fail) throw new Error(s.fail); const pageId = `${taskId}/${++n}`; urls.set(pageId, url); s.open.add(taskId); return { pageId, title: "Page" }; },
    async listTools() { return [{ name: "tool", description: "" }]; },
    async callTool({ tool, args }) {
      s.calls.push(tool);
      const a = args as any;
      try {
        switch (tool) {
          case "track_package": return { ok: true, result: s.parcel };
          case "list_classes": return { ok: true, result: listClasses(s.studio, a.day) };
          case "class_status": return { ok: true, result: classStatus(s.studio, a.classId) };
          case "book_class": { const r = bookClass(s.studio, a.classId); s.studio = r.state; return { ok: true, result: r.result }; }
          case "find_tables": return { ok: true, result: findTables(s.tables, a.day, a.people) };
          case "table_status": return { ok: true, result: tableStatus(s.tables, a.tableId) };
          case "book_table": { const r = bookTable(s.tables, a.tableId); s.tables = r.state; return { ok: true, result: r.result }; }
          case "list_videos": return { ok: true, result: { channel: "Marques", videos: s.videos } };
          case "get_chapters": return { ok: true, result: { title: "Vibe coding", channel: "xQc", chapters: s.chapters.shift() ?? [], description: "", duration: 720 } };
        }
      } catch (e) { return { ok: false, error: (e as Error).message }; }
      return { ok: false, error: "no tool" };
    },
    async closeTask({ taskId }) { s.open.delete(taskId); },
    async thumbnail() { return `data:image/jpeg;base64,${n}`; },
  };
  return { host, s, spot: () => { s.studio = openSpot(s.studio); }, fill: () => { s.studio = fillSpot(s.studio); } };
}

export function harness(over: Partial<Deps> = {}) {
  const browser = fakeBrowser();
  const sent: ToShell[] = [];
  const player: { tool: string; args: Record<string, unknown> }[] = [];
  const db = new Map<string, unknown>();
  let clock = 1_000_000;
  const deps: Deps = {
    browser: browser.host, chat: null, systemOne: null,
    store: { get: async (k) => structuredClone(db.get(k)) as never, put: async (k, v) => { if (v === undefined) db.delete(k); else db.set(k, structuredClone(v)); }, clear: async () => db.clear() },
    send: (m) => sent.push(structuredClone(m)),
    player: async (tool, args) => { player.push({ tool, args }); return { ok: true, result: { seconds: 100 } }; },
    schedule: async () => {},
    video: { channel: "channel/UC", videoId: null, picks: [{ videoId: "pickedvideo", by: "xQc" }] },
    reading: null, frame: async (url) => url, sites: { studio: "http://localhost:8791/", carrier: "http://localhost:8793/track", tables: "http://localhost:8794/" },
    poke: async (site, path) => {
      if (site === "tables") browser.s.tables = path === "/__reset" ? freshTables() : setTaken(browser.s.tables, path === "/__fill");
      else browser.s.studio = path === "/__reset" ? freshState(0) : path === "/__fill" ? fillSpot(browser.s.studio) : openSpot(browser.s.studio);
    },
    carrier: { name: "UPS", url: "", number: "1Z999SECRET" },
    setup: { openrouter: null, tracking: true, carrier: "UPS", model: "m", notion: { on: false, workspace: null, page: null, papers: 0 }, channel: "Marques", problem: null },
    now: () => clock, frameMs: 1, watchMs: 1000, ...over,
  };
  const agent = new Agent(deps);
  const uses = { youtube: agent.use(youtube), pilates: agent.use(pilates), papers: agent.use(papers) };
  uses.youtube.memory.video = structuredClone(video);
  return { agent, ...uses, sent, browser, player, db, deps, pass: (ms: number) => { clock += ms; }, card: (id: string) => agent.cards.get(id)?.spec?.elements };
}
