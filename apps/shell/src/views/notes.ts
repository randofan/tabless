import type { ToShell } from "@tabless/contracts";

export interface Point { id: string; text: string; /** Already in Notion, so it's changed there from now on. */ saved?: true }
export interface Notes { title: string | null; points: Point[]; /** The last word from Notion. */ said: string }

export const point = (text = ""): Point => ({ id: crypto.randomUUID().slice(0, 8), text });
const key = (id: string) => `tabless.reading.${id}`;
const open = new Map<string, Set<(n: Notes) => void>>();

/** Notes stay in this browser until you save them to Notion. Resetting the demo leaves them alone, and no model sees them. */
export function readNotes(id: string): Notes {
  try { const n = JSON.parse(localStorage.getItem(key(id)) ?? "") as Notes; if (Array.isArray(n.points)) return n; } catch { /* none yet */ }
  return { title: null, points: [], said: "" };
}
export function writeNotes(id: string, n: Notes) { try { localStorage.setItem(key(id), JSON.stringify(n)); return true; } catch { return false; } }

/** Marks what Notion now has. It's written down even when the paper was closed meanwhile, so nothing gets saved twice. */
export function notesSaved(m: Extract<ToShell, { type: "notes.saved" }>) {
  const n = readNotes(m.paperId), ids = new Set(m.pointIds);
  const next: Notes = { ...n, said: m.said, points: n.points.map((p) => (ids.has(p.id) ? { ...p, saved: true as const } : p)) };
  writeNotes(m.paperId, next);
  open.get(m.paperId)?.forEach((f) => f(next));
}
export function onSaved(id: string, f: (n: Notes) => void) {
  const all = open.get(id) ?? new Set(); open.set(id, all.add(f));
  return () => { all.delete(f); };
}
