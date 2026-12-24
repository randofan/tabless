import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { ToAgent } from "@tabless/contracts";
import { onSaved, point, readNotes, writeNotes, type Notes, type Point } from "./notes.ts";
import { openWindow, View } from "./View.tsx";

export interface PaperRef { id: string; title: string; source: string; url: string }
type Save = Extract<ToAgent, { type: "notes.save" }>;
const over = (el: Element) => { const r = el.getBoundingClientRect(); return { left: screenX + r.left, top: screenY + (outerHeight - innerHeight) + r.top, width: r.width, height: r.height }; };

/** The paper on one side, a bulleted list of notes on the other. */
export function Reader({ label, paper, read, notion, onSave, onConnect, onClose }: { label: string; paper: PaperRef; /** Undefined while its site is asked. */ read?: string | null; /** Where notes go, once there is a page. */ notion: { url: string } | null; onSave: (m: Save) => boolean; onConnect: () => void; onClose: () => void }) {
  const [notes, setNotes] = useState<Notes>(() => ({ ...readNotes(paper.id), said: "" }));
  const [kept, setKept] = useState(true);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const focus = useRef<{ id: string; at: number } | null>(null);
  const [blank, setBlank] = useState(point);

  const saved = notes.points.filter((p) => p.saved);
  const open = notes.points.filter((p) => !p.saved);
  // There is always a bullet to type in.
  const rows = open.length ? open : [blank];
  const ready = open.filter((p) => p.text.trim());
  const title = notes.title ?? paper.title;

  const change = (n: Partial<Notes>) => { const next = { ...notes, said: "", ...n }; setNotes(next); setKept(writeNotes(paper.id, next)); setProblem(""); };
  const setRows = (to: Point[], at?: { id: string; at: number }) => { if (at) focus.current = at; change({ points: [...saved, ...to] }); };

  useEffect(() => onSaved(paper.id, (n) => { setNotes(n); setSaving(false); setBlank(point()); }), [paper.id]);
  useEffect(() => { list.current?.querySelector<HTMLTextAreaElement>("li:last-child textarea")?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const f = focus.current;
    if (!f) return;
    focus.current = null;
    const box = list.current?.querySelector<HTMLTextAreaElement>(`[data-point="${f.id}"]`);
    box?.focus(); box?.setSelectionRange(f.at, f.at);
  });

  const go = (n: number, end: boolean) => { const p = rows[n]; const box = p && list.current?.querySelector<HTMLTextAreaElement>(`[data-point="${p.id}"]`); if (box) { box.focus(); const at = end ? box.value.length : 0; box.setSelectionRange(at, at); } };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>, n: number) => {
    if (e.nativeEvent.isComposing) return;
    const { selectionStart: a, selectionEnd: b, value } = e.currentTarget, p = rows[n]!;
    if (e.key === "Enter") {
      e.preventDefault();
      const next = point(value.slice(b));
      setRows([...rows.slice(0, n), { ...p, text: value.slice(0, a) }, next, ...rows.slice(n + 1)], { id: next.id, at: 0 });
    } else if (e.key === "Backspace" && a === 0 && b === 0 && n > 0) {
      e.preventDefault();
      const before = rows[n - 1]!;
      setRows([...rows.slice(0, n - 1), { ...before, text: before.text + value }, ...rows.slice(n + 1)], { id: before.id, at: before.text.length });
    } else if (e.key === "ArrowUp" && a === 0 && b === 0 && n > 0) { e.preventDefault(); go(n - 1, true); }
    else if (e.key === "ArrowDown" && a === value.length && n < rows.length - 1) { e.preventDefault(); go(n + 1, false); }
  };
  /** Several lines become several bullets. */
  const paste = (e: ClipboardEvent<HTMLTextAreaElement>, n: number) => {
    const lines = e.clipboardData.getData("text/plain").split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]\s+)?/, "").trimEnd()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = e.currentTarget, p = rows[n]!;
    const added = lines.slice(1).map(point), last = added.at(-1)!, at = last.text.length;
    last.text += value.slice(b);
    setRows([...rows.slice(0, n), { ...p, text: value.slice(0, a) + lines[0] }, ...added, ...rows.slice(n + 1)], { id: last.id, at });
  };

  const save = () => {
    if (saving) return;
    if (!notion) return onConnect();
    if (!ready.length) return setProblem("Nothing new to save");
    setProblem("");
    if (onSave({ type: "notes.save", paperId: paper.id, title: title.trim() || paper.title, url: paper.url, points: ready.slice(0, 90).map((p) => ({ id: p.id, text: p.text.trim() })) })) setSaving(true);
  };
  const status = saving ? "Saving to Notion" : problem || notes.said || (!kept ? "Not kept: this browser is blocking storage" : "");

  return (
    <View label={label} title={paper.title} onClose={onClose}>
      <div className="reader">
        {read === undefined ? <div className="reader-page reader-away paper"><p className="body muted" role="status">Opening {paper.source}</p></div> : read ? <iframe className="reader-page" title={paper.title} src={/\.pdf$|arxiv\.org\/pdf\//.test(read) ? `${read}#navpanes=0&view=FitH` : read} /> : (
          <div className="reader-page reader-away paper">
            <p className="body">{paper.source} won't show its pages inside another one.</p>
            <button className="btn btn-secondary button" onClick={(e) => openWindow(paper.url, over(e.currentTarget.parentElement!))}>Open it in a window here</button>
          </div>
        )}
        <section className="notes paper" aria-label="Notes">
          <div className="notes-head">
            <input className="title" value={title} aria-label="Title in Notion" onChange={(e) => change({ title: e.target.value })} />
            <button className="btn btn-primary button" disabled={saving} onClick={save}>{notion ? "Save to Notion" : "Connect Notion"}</button>
          </div>
          <p className="notes-link small muted clip">{paper.url.replace(/^https?:\/\//, "")}</p>
          <div className="points">
            {saved.length > 0 && <ul aria-label="In Notion">{saved.map((p) => <li key={p.id} className="muted">{p.text}</li>)}</ul>}
            <ul ref={list}>
              {rows.map((p, n) => (
                <li key={p.id}>
                  <textarea rows={1} data-point={p.id} value={p.text} disabled={saving && ready.includes(p)} aria-label={`Note ${n + 1}`} placeholder={rows.length === 1 && !saved.length ? "What stands out?" : undefined}
                    onChange={(e) => setRows(rows.map((x) => (x === p ? { ...x, text: e.target.value } : x)))} onKeyDown={(e) => key(e, n)} onPaste={(e) => paste(e, n)} />
                </li>
              ))}
            </ul>
          </div>
          <div className="notes-foot small"><span role="status">{status}</span>{notion && saved.length > 0 && !saving && <button className="link" onClick={(e) => openWindow(notion.url, over(e.currentTarget.closest(".notes")!))}>See it in Notion</button>}</div>
        </section>
      </div>
    </View>
  );
}
