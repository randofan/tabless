import { createContext, Fragment, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { Search, X } from "lucide-react";
import { defineRegistry, JSONUIProvider, Renderer, useActions } from "@json-render/react";
import { catalog, type Block, type Button as ButtonProps, type Row } from "@tabless/catalog";
import type { CardState } from "@tabless/contracts";
import type { PlayerHost } from "../player-host/host.ts";
import { search, type PaperRow } from "./papers.ts";

interface CardContext { pending: string | null; dismiss?: () => void; dismissText?: string; offer?: boolean; colour: string; player: PlayerHost | null }
export const CardCtx = createContext<CardContext>({ pending: null, player: null, colour: "gray" });

export const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(Math.floor(s % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
};
const PlayIcon = () => <svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 2l7 4-7 4z" /></svg>;

/** A video that isn't playing lays its card out as one row. */
const isOffer = (c: CardState) => c.spec?.elements.body?.type === "Video" && !c.spec.elements.body.props.playing;

function Head({ text, status }: { text: string; status?: { tone: string; word: string } | null }) {
  const { pending, dismiss, dismissText } = useContext(CardCtx);
  return (
    <div className="card-head small">
      <span className={text === "𝕏" ? "figure mark" : "clip"}>{text}</span>
      {pending && <span className="live-dot" role="status" aria-label={pending} />}
      <span className="card-end">
        {status && <span className={`status ${status.tone}`}>{status.word}</span>}
        {dismiss && dismissText && <button className="btn btn-secondary button" onClick={dismiss}>{dismissText}</button>}
        {dismiss && !dismissText && <button className="icon-btn dismiss" aria-label="Dismiss" onClick={dismiss}><X strokeWidth={1.5} /></button>}
      </span>
    </div>
  );
}
/** Everything pressable in a card goes through here. */
function usePress() {
  const { execute } = useActions();
  return (action: string, params: Record<string, unknown>) => void execute({ action: "press", params: { action, params } } as never);
}
type Props<T extends Block["type"]> = Omit<Extract<Block, { type: T }>, "type">;

function Press({ b, main, off }: { b: ButtonProps; main?: boolean; off?: boolean }) {
  const press = usePress();
  return <button className={`btn button ${main ? "btn-primary" : "btn-secondary"}`} aria-label={b.label} disabled={b.off || off} onClick={() => press(b.action, b.params)}>{b.text}</button>;
}

function Rows({ rows }: Props<"Rows">) {
  const { pending } = useContext(CardCtx);
  return (
    <ul className="options">
      {rows.map((r: Row) => (
        <li className={`option${r.picked ? " picked" : ""}${r.button?.off ? " full" : ""}`} key={r.id}>
          {r.figure && <span className="when num"><span className="figure">{r.figure}</span>{r.unit && <span className="small"> {r.unit}</span>}</span>}
          <div>
            <p className="small"><span className="main">{r.main}</span> {r.detail && <span className="muted">{r.detail}</span>}</p>
            {(r.places || r.note) && (
              <p className="seats num">
                {/* One square per place, open ones outlined. The words say the same. */}
                {r.places && Array.from({ length: r.places.of }, (_, n) => <i key={n} className={n >= r.places!.of - r.places!.open ? "open" : ""} aria-hidden="true" />)}
                {r.note && <span className={`small${r.strong ? " few" : " muted"}`}>{r.note}</span>}
              </p>
            )}
          </div>
          {r.button ? <Press b={r.button} main={r.picked} off={!!pending} /> : r.end && <span className="end small">{r.end}</span>}
        </li>
      ))}
    </ul>
  );
}
function Prose({ parts }: Props<"Prose">) {
  const press = usePress();
  return <p className="answer body">{parts.map((p, n) => ("text" in p ? <Fragment key={n}>{p.text}</Fragment> : <button key={n} className="chip" aria-label={p.label} onClick={() => press(p.action, p.params)}>{p.chip}</button>))}</p>;
}
function Field({ label, hint, button, action, params }: Props<"Field">) {
  const press = usePress(), { pending } = useContext(CardCtx), [text, setText] = useState("");
  const send = (e: FormEvent) => { e.preventDefault(); if (text.trim()) press(action, { ...params, text: text.trim() }); };
  return (
    <form className="field" onSubmit={send}>
      <textarea className="body" rows={1} value={text} aria-label={label} placeholder={hint ?? label} maxLength={5000} onChange={(e) => setText(e.target.value)} />
      <button className="btn btn-primary button" disabled={!text.trim() || !!pending}>{button}</button>
    </form>
  );
}

function Video({ videoId, title, start, playing, duration, chapters }: Props<"Video">) {
  const press = usePress();
  const { player } = useContext(CardCtx);
  const from = (n: number) => chapters[n]!.seconds;
  const on = (n: number) => playing && start >= from(n) && (n + 1 === chapters.length || start < from(n + 1));
  const still = <img src={`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hq720.jpg`} alt={`Still from ${title}`} onError={(e) => { const sd = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`; if (e.currentTarget.src !== sd) e.currentTarget.src = sd; }} />;
  // Not playing, it's only an offer: a small still and one button.
  if (!playing) return (
    <>
      <div className="stage poster">{still}{duration && <span className="length small num">{clock(duration)}</span>}</div>
      <button className="btn btn-primary button" aria-label={`Play video, ${title}`} onClick={() => press("play", { videoId, at: start })}>Play</button>
    </>
  );
  return (
    <>
      <div className="stage">{player ? <iframe title={title} ref={(f) => player.attach(f)} src={`${player.origin}/?shell=${encodeURIComponent(location.origin)}`} allow="tools; autoplay; encrypted-media; fullscreen; picture-in-picture" /> : still}</div>
      {chapters.length > 0 && (
        <>
          {/* Chapter lengths to scale. The list below says the same in words. */}
          {duration && <div className="chapter-bar" aria-hidden="true">{chapters.map((c, n) => <i key={c.seconds} data-on={on(n)} style={{ flexGrow: Math.max(1, (chapters[n + 1]?.seconds ?? duration) - c.seconds) }} />)}</div>}
          <ol className="chapters" aria-label="Chapters">
            {chapters.map((c, n) => <li key={c.seconds}><button className="chapter small" data-on={on(n)} aria-label={`Play from ${clock(c.seconds)}, ${c.title}`} onClick={() => press("seek", { seconds: c.seconds })}><time>{clock(c.seconds)}</time><span className="clip">{c.title}</span></button></li>)}
          </ol>
        </>
      )}
    </>
  );
}

/** One paper, with the next fading out under it, or three. Typing swaps in the closest matches from all of them. */
function Papers({ papers }: { papers: PaperRow[] }) {
  const press = usePress();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const typed = !!text.trim();
  const found = search(papers, text), more = found.length > 1;
  const shown = typed || open ? found : found.slice(0, 2);
  return (
    <>
      <label className="search">
        <Search strokeWidth={2} aria-hidden="true" />
        <input type="text" enterKeyHint="search" className="body" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Search ${papers.length} papers`} aria-label="Search papers" autoComplete="off" spellCheck={false} />
        {text && <button className="icon-btn" aria-label="Clear search" onClick={() => setText("")}><X strokeWidth={1.5} /></button>}
      </label>
      <p className="sr" role="status">{typed ? (found.length ? `Showing ${found.length}` : "") : ""}</p>
      {found.length ? (
        <ul className="papers">
          {shown.map((p, n) => {
            const peek = n > 0 && !typed && !open;
            return (
              <li key={p.id} data-peek={peek} inert={peek} aria-hidden={peek || undefined}>
                <div><p className="paper-title body">{p.title}</p><p className="small muted clip">{typed && p.started ? "In progress · " : ""}{p.source}</p></div>
                <button className={`btn button ${n ? "btn-secondary" : "btn-primary"}`} aria-label={`Read ${p.title}`} onClick={() => press("open", { id: p.id })}>Read</button>
              </li>
            );
          })}
        </ul>
      ) : <p className="none body">No papers match “{text.trim()}”</p>}
      {more && !typed && <button className="more small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</button>}
    </>
  );
}

type Scan = { label: string; time: string; place: string | null };
/** Where the parcel has been, oldest to newest, one stop per place. */
function Timeline({ events }: { events: Scan[] }) {
  const stops = [...events].reverse().filter((e, n, all) => e.place && e.place !== all[n - 1]?.place).slice(-5);
  const scans = (list: Scan[]) => <ol className="scans small">{list.map((e, i) => <li key={i}><span>{e.label}{e.place && <span className="muted"> · {e.place}</span>}</span><time>{e.time}</time></li>)}</ol>;
  if (stops.length < 2) return scans(events);
  return (
    <>
      <ol className="route small" aria-label="Route" data-arrived={/^delivered/i.test(events[0]!.label)}>
        {stops.map((e, n) => {
          const last = n === stops.length - 1 ? events.find((x) => x.place === e.place)! : e;
          return <li key={n}><span className="stop">{e.place!.split(",")[0]}</span><time className="muted">{last.time.match(/[A-Z][a-z]{2} \d{1,2}\b/)?.[0]}</time></li>;
        })}
      </ol>
      <details className="small"><summary>All {events.length} scans</summary>{scans(events)}</details>
    </>
  );
}

const noop = async () => {};
export const { registry } = defineRegistry(catalog, {
  components: {
    Card: ({ props, children }) => (
      <article className={`card site-${useContext(CardCtx).colour}${useContext(CardCtx).offer ? " offer" : ""}`}><Head text={props.label} status={props.status} /><h2 className="title" title={useContext(CardCtx).offer ? props.title : undefined}>{props.title}</h2>{children}</article>
    ),
    Timeline: ({ props }) => <Timeline events={props.events} />,
    Stat: ({ props }) => <p className="stat figure">{props.value}{props.caption && <span className="small muted"> {props.caption}</span>}</p>,
    Facts: ({ props }) => <dl className="facts small">{props.facts.map((f, n) => <Fragment key={n}><dt>{f.label}</dt><dd>{f.value}</dd></Fragment>)}</dl>,
    Rows: ({ props }) => <Rows {...props} />,
    Prose: ({ props }) => <Prose {...props} />,
    Image: ({ props }) => <img className="picture" src={props.src} alt={props.alt} referrerPolicy="no-referrer" />,
    Buttons: ({ props }) => <div className="buttons">{props.buttons.map((b, n) => <Press key={n} b={b} main={n === 0} />)}</div>,
    Field: ({ props }) => <Field {...props} />,
    Video: ({ props }) => <Video {...props} />,
    Papers: ({ props }) => <Papers papers={props.papers} />,
  },
  actions: { press: noop },
});

/** Cards that have already arrived. One that only changes column is built again, and must not fade in twice. */
const arrived = new Set<string>();

export function CardView({ card, player, onAction, onDismiss, dismissText, linked = false, leaving = false }: { linked?: boolean; leaving?: boolean; dismissText?: string; card: CardState; player: PlayerHost | null; onAction: (action: string, params: Record<string, unknown>) => void; onDismiss?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(card.spec);
  const [moved] = useState(() => arrived.has(card.cardId));
  useEffect(() => { arrived.add(card.cardId); }, [card.cardId]);
  // An update in place cross-fades; the card itself never moves or remounts.
  useEffect(() => {
    if (seen.current && seen.current !== card.spec && !matchMedia("(prefers-reduced-motion: reduce)").matches) ref.current?.animate?.([{ opacity: 0.3 }, { opacity: 1 }], { duration: 120 });
    seen.current = card.spec;
  }, [card.spec]);
  const live = useRef(onAction);
  live.current = onAction;
  const handlers = useRef({ press: (p: Record<string, unknown>) => live.current(String(p.action), p.params as Record<string, unknown>) }).current;
  return (
    <div className="cell" data-card={card.cardId} data-linked={linked} data-moved={moved} inert={leaving && !onDismiss} style={{ viewTransitionName: `card-${card.cardId.replace(/[^\w-]/g, "_")}` }} ref={ref}>
      <CardCtx.Provider value={{ offer: isOffer(card), colour: card.colour, pending: card.pending, dismiss: onDismiss, dismissText, player }}>
        {card.spec
          ? <JSONUIProvider registry={registry} handlers={handlers}><Renderer spec={card.spec as never} registry={registry} /></JSONUIProvider>
          : <article className="card" aria-busy="true"><Head text={card.pending ?? "Working"} /><div className="skeleton" aria-hidden="true"><i /><i /><i /></div></article>}
      </CardCtx.Provider>
    </div>
  );
}
