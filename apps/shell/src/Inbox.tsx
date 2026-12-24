import { useEffect, useState, type CSSProperties, type Ref } from "react";
import { Settings } from "lucide-react";
import type { CardState, Finished, InboxItem } from "@tabless/contracts";

const headline = (n: number) => (n === 0 ? "You're all caught up" : n === 1 ? "One thing to look at" : `${n} things to look at`);
const ago = (ms: number) => { const m = Math.floor(ms / 60_000); return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : "Earlier"; };
export type Answer = (cardId: string, change: boolean) => void;

/** One line: what happened, leading to its card. The same line is what peeks in when the inbox is out of sight. */
export function Line({ item, onFollow }: { item: InboxItem; onFollow: (cardId: string) => void }) {
  return <a href={`#${item.cardId}`} onClick={(e) => { e.preventDefault(); onFollow(item.cardId); }}><span className="lead">{item.text.split("𝕏").flatMap((t, n) => (n ? [<span key={n} className="mark">𝕏</span>, t] : [t]))}</span></a>;
}
/** The two ways to answer a line that could change the plan. */
export function Choice({ item, onAnswer }: { item: InboxItem; onAnswer: Answer }) {
  const { choice } = item;
  if (!choice) return null;
  return (
    <div className="choice">
      <span className="small">{choice.question}</span>
      <button className="btn btn-secondary button" onClick={() => onAnswer(item.cardId, false)}>{choice.keep}</button>
      <button className="btn btn-primary button" onClick={() => onAnswer(item.cardId, true)}>{choice.change}</button>
    </div>
  );
}

const time = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const days = (at: number, now: number) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
const day = (at: number, now: number) => (["Today", "Yesterday"][days(at, now)] ?? new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }));
/** Newest first, under the day each was finished. */
export function byDay(finished: Finished[], now: number) {
  const out: { day: string; items: Finished[] }[] = [];
  for (const f of [...finished].sort((a, b) => b.at - a.at)) {
    const d = day(f.at, now);
    if (out.at(-1)?.day === d) out.at(-1)!.items.push(f); else out.push({ day: d, items: [f] });
  }
  return out;
}

interface InboxProps {
  ref?: Ref<HTMLElement>; items: InboxItem[]; cards: Record<string, CardState>; ready?: boolean;
  /** Finished lines, still here while they're crossed out. */
  leaving?: Record<string, InboxItem & { stay: number }>;
  finished?: Finished[]; past?: boolean; onPast?: (past: boolean) => void;
  onFollow: (cardId: string) => void; onAnswer: Answer; onSettings: () => void;
}
/** A summary of the day that doubles as a table of contents: each line leads to its block below, in the same order. What just arrived comes first. What's finished is a press away. */
export function Inbox({ ref, items, leaving = {}, finished = [], past = false, onPast, cards, ready = true, onFollow, onAnswer, onSettings }: InboxProps) {
  const rows = [...items.filter((i) => cards[i.cardId]), ...Object.values(leaving)].sort((a, b) => Number(a.done) - Number(b.done) || (b.newAt ?? 0) - (a.newAt ?? 0) || (cards[a.cardId]?.order ?? 0) - (cards[b.cardId]?.order ?? 0));
  const fresh = rows.some((i) => i.newAt), [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!fresh) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [fresh, items, past]);
  const left = rows.filter((i) => !i.done && !(i.cardId in leaving)).length;
  return (
    <section className="inbox" aria-label="Inbox" ref={ref}>
      <header className="inbox-head">
        <h1 className="title">{past ? "Finished" : "Inbox"}</h1>
        <span className="small muted">{past ? "Newest first" : ready ? headline(left) : "Getting your day"}</span>
        <span className="inbox-links">
          {onPast && (past || finished.length > 0) && <button className="link small muted" onClick={() => onPast(!past)}>{past ? "Back to inbox" : "Finished"}</button>}
          <button className="link small muted" onClick={onSettings}>Set up connections</button>
          <button className="icon-btn" aria-label="Settings" onClick={onSettings}><Settings strokeWidth={2} /></button>
        </span>
      </header>
      {past ? (
        <div className="finished">
          {finished.length === 0 && <p className="small muted">Nothing finished yet</p>}
          {byDay(finished, now).map((d) => (
            <section key={d.day} aria-label={d.day}>
              <h2 className="small muted">{d.day}</h2>
              <ul>{d.items.map((f) => <li key={`${f.cardId} ${f.at}`} data-site={f.colour}><div className="inbox-line"><p><span className="body">{f.text}</span> <span className="small muted">{f.detail}</span></p><time className="small muted" dateTime={new Date(f.at).toISOString()}>{time(f.at)}</time></div></li>)}</ul>
            </section>
          ))}
        </div>
      ) : rows.length > 0 && (
        <ul>
          {rows.map((i) => {
            const out = leaving[i.cardId];
            return (
              // A line that arrives again is a new line, so it opens up again.
              <li key={`${i.cardId} ${i.newAt ? "new" : ""}`} className={i.done ? "done" : ""} data-new={!!i.newAt} data-leaving={!!out} style={out && { "--stay": `${out.stay}ms` } as CSSProperties} data-site={i.colour}>
                <div className="inbox-line">
                  <p><Line item={i} onFollow={onFollow} /> <span className="small muted">{i.detail}</span></p>
                  {out ? <span className="when small">Finished</span> : i.newAt && <span className="when small">{ago(now - i.newAt)}</span>}
                  <Choice item={i} onAnswer={onAnswer} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
