// A reading list kept on one Notion page: a heading for each paper, its link on the next line, notes as bullets.
// It searches, reads and adds. Nothing here can change or delete what's there: `allowed` is every tool it can call.
import type { CallTool } from "./mcp.ts";
import { McpError } from "./mcp.ts";

export interface Paper {
  id: string;
  title: string;
  url: string;
  /** Has notes, and ends in a bullet left empty: where you'd go on. */
  started: boolean;
}
export interface PageRef { id: string; title: string; url: string }
export interface Entry { title: string; url: string; points: string[] }
export interface Saved { /** The heading the notes went under. */ under: string; added: "entry" | "points" }
export interface ReadingList { list(): Promise<Paper[]>; save(e: Entry): Promise<Saved> }

const allowed = { search: "notion-search", read: "notion-fetch", add: "notion-update-page", check: "notion-get-async-task", who: "notion-get-self" } as const;
const UNSURE = "Notion didn't confirm the save. Look at your page before saving again";

/** The page id at the end of a Notion link. */
export const pageIdOf = (url: string) => { try { const u = new URL(url); return /(^|\.)notion\.(so|site|com)$/.test(u.hostname) ? /([0-9a-f]{32})$/i.exec(u.pathname.replaceAll("-", ""))?.[1]?.toLowerCase() ?? null : null; } catch { return null; } };

/** One spelling for links that lead to the same paper. */
export function sameLink(url: string) {
  let u = url.trim();
  try { u = decodeURI(u); } catch { /* already plain */ }
  u = u.replace(/^https?:\/\/(www\.)?/i, "").replace(/#.*$/, "").replace(/[?&](utm_\w+|ref|source)=[^&]*/g, "").replace(/\/+$/, "");
  const arxiv = /^arxiv\.org\/(?:abs|pdf|html)\/([^?]+?)(?:v\d+)?(?:\.pdf)?(?:\?.*)?$/i.exec(u);
  return arxiv ? `arxiv:${arxiv[1]}` : u.toLowerCase();
}
/** Short and steady, so notes kept in the browser find their paper again. */
function idOf(url: string) {
  let a = 0x811c9dc5, b = 0x1000193;
  for (const c of sameLink(url)) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 0x01000193) >>> 0; b = Math.imul(b ^ n, 0x5bd1e995) >>> 0; }
  return a.toString(36) + b.toString(36);
}

// ---------- reading Notion's Markdown ----------
/** Words only: no links, marks, tags or backslashes. */
export function plain(md: string) {
  const held: string[] = [];
  return md.replace(/\\(.)/g, (_, c) => `\u0001${held.push(c) - 1}\u0002`)
    .replace(/\s*\{(?:color|toggle)[^}]*\}\s*$/, "").replace(/<[^>]+>/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|~~|`|(?<!\w)[*_]|[*_](?!\w)/g, "")
    .replace(/\u0001(\d+)\u0002/g, (_, n) => held[Number(n)]!).trim();
}
/** User's words, so that Notion takes them as words. */
export const literal = (s: string) => s.replace(/\s*\r?\n\s*/g, " ").replace(/[\\*~`$[\]<>{}|^_]/g, "\\$&");
const linkIn = (line: string) => { const m = /\]\(<?(https?:\/\/[^\s)>]+)/.exec(line) ?? /(https?:\/\/[^\s<>()\]"]+)/.exec(line); return m ? m[1]!.replace(/\\(.)/g, "$1") : null; };

interface Section extends Paper { links: string[]; level: number; lines: string[] }
const nothing = /^\s*(<\/?ul>|<\/?ol>|<li>\s*<\/li>|<p\s*\/>|<empty-block\s*\/>|[-*]\s*)?\s*$/;

/** The body of a page, as lines. */
export function bodyOf(text: string) {
  const from = text.indexOf("<content>"), to = text.lastIndexOf("</content>");
  return (from < 0 ? text : text.slice(from + 9, to < 0 ? undefined : to)).split("\n");
}
/** Every heading with a link straight under it, down to the next heading like it. */
export function sections(lines: string[]): Section[] {
  const heads: { at: number; level: number; text: string }[] = [];
  let code = false;
  lines.forEach((l, at) => {
    if (/^\s*```/.test(l)) code = !code;
    const m = code ? null : /^\s*(#{1,4}) (.+)$/.exec(l);
    if (m) heads.push({ at, level: m[1]!.length, text: plain(m[2]!) });
  });
  const out: Section[] = [];
  heads.forEach((h, n) => {
    const stop = heads.slice(n + 1).find((x) => x.level <= h.level)?.at ?? lines.length;
    const body = lines.slice(h.at, stop);
    const links = under(body), url = links.find((u) => /arxiv\.org\/|\.pdf($|[?#])/i.test(u)) ?? links[0];
    if (!url || !h.text) return;
    out.push({ id: idOf(url), title: h.text, url, started: open(body), links, level: h.level, lines: body });
  });
  return out;
}
/** The links a paper starts with. Some have a post about it first, and then the paper itself. */
function under(body: string[]) {
  const links: string[] = [];
  for (const l of body.slice(1).filter((l) => l.trim())) {
    const link = /^\s*(#{1,4} |[-*] |<li>)/.test(l) ? null : linkIn(l);
    if (link) links.push(link); else if (links.length || /^\s*(#|[-*] |<ul>)/.test(l)) break;
  }
  return links;
}
function open(body: string[]) {
  const rest = body.filter((l) => l.trim() && !/^\s*(<\/ul>|<p\s*\/>|<empty-block\s*\/>)\s*$/.test(l));
  return /^\s*(<li>\s*<\/li>|[-*])\s*$/.test(rest.at(-1) ?? "") || (rest.at(-1)?.trim() === "</li>" && rest.at(-2)?.trim() === "<li>");
}

/** Where new bullets go: after the last thing written, and so above a bullet left empty. Text to look for, best first. */
export function anchors(all: string[], s: Section): string[] {
  const deep = (l: string) => /^\t*/.exec(l)![0].length;
  const base = Math.min(...s.lines.slice(1).filter((l) => l.trim()).map(deep));
  let end = s.lines.length - 1;
  while (end > 0 && (nothing.test(s.lines[end]!) || deep(s.lines[end]!) > base)) end--;
  let from = end;
  if (s.lines[end]!.trim() === "</li>") for (let open = 0; from > 0; from--) { const l = s.lines[from]!.trim(); if (l === "</li>") open++; if (l === "<li>" && --open === 0) break; }
  const page = `\n${all.join("\n")}\n`;
  const once = (a: number, b: number) => {
    for (; a >= 0; a--) { const t = s.lines.slice(a, b + 1).join("\n"), at = page.indexOf(`\n${t}\n`); if (at >= 0 && page.indexOf(t, at + 2) < 0 && page.indexOf(t) === at + 1) return t; }
    return null;
  };
  const found = [once(from, end), from < end ? once(from + 1, end - 1) : null];
  return [...new Set(found.filter((x): x is string => x !== null))];
}

export function notion(call: CallTool, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const page = async (id: string) => {
    let r: any;
    try { r = await call(allowed.read, { id }); }
    catch (e) { throw notFound(e) ? new Error("Notion can't open that page. Choose another one") : e; }
    if (typeof r?.text !== "string") throw new Error("Notion's answer didn't make sense");
    return { title: String(r.title || "Untitled"), url: String(r.url ?? ""), lines: bodyOf(r.text) };
  };
  async function insert(id: string, content: string, position: object) {
    let r: any;
    try { r = await call(allowed.add, { page_id: id, command: "insert_content", content, position, allow_async: false }); }
    catch (e) { if (e instanceof McpError && !e.refused) throw new Error(UNSURE); throw e; }
    // A slow one is finished in the background.
    for (let n = 0; r?.object === "async_task" && r.status !== "succeeded"; n++) {
      if (r.status === "failed") throw new Error("Notion couldn't save that");
      if (n === 8) throw new Error(UNSURE);
      await wait((r.poll_after_seconds ?? 2) * 1000);
      r = await call(allowed.check, { task_id: r.id }).catch(() => { throw new Error(UNSURE); });
    }
  }
  return {
    async workspace(): Promise<string | null> { return (await call(allowed.who, {}).catch(() => null))?.workspace?.name ?? null; },
    async search(query: string): Promise<PageRef[]> {
      const id = pageIdOf(query);
      if (id) { const p = await page(id); return [{ id, title: p.title, url: query }]; }
      const r = await call(allowed.search, { query, page_size: 8, max_highlight_length: 0 });
      return ((r?.results ?? []) as any[]).filter((x) => x.type === "page" && x.id).map((x) => ({ id: String(x.id), title: plain(String(x.title || "Untitled")), url: String(x.url ?? "") }));
    },
    page(id: string): ReadingList {
      return {
        /** New entries go at the end of the page, so the last is the newest. */
        async list() {
          const seen = new Set<string>();
          return sections((await page(id)).lines).reverse().filter((s) => !seen.has(s.id) && seen.add(s.id)).map(({ id, title, url, started }) => ({ id, title, url, started }));
        },
        async save({ title, url, points }) {
          const { lines } = await page(id), all = sections(lines), name = title.trim().toLowerCase();
          const entry = all.find((s) => s.links.some((l) => sameLink(l) === sameLink(url))) ?? all.find((s) => s.title.toLowerCase() === name);
          const bullets = points.map((p) => `- ${literal(p)}`).join("\n");
          if (!entry) {
            const to = encodeURI(decode(url)).replaceAll("(", "%28").replaceAll(")", "%29");
            await insert(id, `${"#".repeat(all.at(-1)?.level ?? 1)} ${literal(title)}\n[${literal(url)}](${to})\n${bullets}`, { type: "end" });
            return { under: title, added: "entry" };
          }
          for (const anchor of anchors(lines, entry)) {
            // Refused because the spot wasn't found: nothing was written, so the next way of naming it is safe to try.
            try { await insert(id, bullets, { type: "after_content", anchor }); return { under: entry.title, added: "points" }; }
            catch (e) { if (!notFound(e)) throw e; }
          }
          throw new Error(`Couldn't find the end of “${entry.title}” in Notion. Nothing was saved`);
        },
      };
    },
  };
}
/** The tool ran and said no, as opposed to being busy or out of reach. */
const notFound = (e: unknown) => e instanceof McpError && e.refused && e.code !== "" && e.code !== "rate_limited" && !/^\d/.test(e.code);
const decode = (u: string) => { try { return decodeURI(u); } catch { return u; } };
