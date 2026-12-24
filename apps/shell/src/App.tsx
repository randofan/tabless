import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { X } from "lucide-react";
import type { CardState, ToAgent, ToShell } from "@tabless/contracts";
import { initial, reduce } from "./state.ts";
import { PlayerHost } from "./player-host/host.ts";
import { CardView } from "./cards/registry.tsx";
import { CommandBar } from "./command-bar/CommandBar.tsx";
import { useVoice } from "./command-bar/voice.ts";
import { ApprovalBar } from "./ApprovalBar.tsx";
import { Logo } from "./Logo.tsx";
import { Inbox } from "./Inbox.tsx";
import { Peek } from "./Peek.tsx";
import { Reader, type PaperRef } from "./views/Reader.tsx";
import { notesSaved } from "./views/notes.ts";
import { openWindow, View } from "./views/View.tsx";
import { Connections } from "./views/Connections.tsx";
import { Side } from "./side/Side.tsx";

/** Only loaded at /?dev, and never part of a build. */
const DevPanel = import.meta.env?.DEV && new URLSearchParams(globalThis.location?.search).has("dev") ? lazy(() => import("./DevPanel.tsx")) : null;

/** Two even columns, filled left to right, so a tall block never leaves a hole beside a short one. */
export function Columns({ children }: { children: ReactNode[] }) {
  return <div className="columns" data-single={children.length < 2}>{[0, 1].map((side) => <div className="column" key={side}>{children.filter((_, i) => i % 2 === side)}</div>)}</div>;
}

/** Nothing in it to press, so looking at it is all there is to do. */
const readOnly = (c?: CardState) => !!c?.spec && Object.values(c.spec.elements).every((e) => ["Card", "Stat", "Facts", "Timeline", "Image"].includes(e.type) || (e.type === "Rows" && !(e.props.rows as { button?: object }[]).some((r) => r.button)));

/** Calls back once, after a while. */
function Later({ ms, then }: { ms: number; then: () => void }) {
  const run = useRef(then);
  run.current = then;
  useEffect(() => { const t = setTimeout(() => run.current(), ms); return () => clearTimeout(t); }, [ms]);
  return null;
}

export function App() {
  const [state, dispatch] = useReducer(reduce, initial);
  const [online, setOnline] = useState(true);
  const socket = useRef<WebSocket | null>(null);
  const player = useMemo(() => new PlayerHost(`http://localhost:${__PORTS__.player}`, (text) => dispatch({ type: "notice", text })), []);

  const send = useCallback((m: ToAgent) => {
    if (socket.current?.readyState === WebSocket.OPEN) { socket.current.send(JSON.stringify(m)); return true; }
    dispatch({ type: "notice", text: "The agent isn't connected. Check that npm run dev is still running." });
    return false;
  }, []);

  useEffect(() => {
    let stopped = false, retry: ReturnType<typeof setTimeout>;
    const open = () => {
      const ws = new WebSocket(`ws://localhost:${__PORTS__.agent}/session`);
      socket.current = ws;
      ws.onopen = () => setOnline(true);
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data) as ToShell;
        dispatch(m);
        if (m.type === "notes.saved") notesSaved(m);
        if (m.type === "tool.call") void player.call(m.tool, m.args).then((result) => ws.send(JSON.stringify({ type: "tool.result", callId: m.callId, result })));
      };
      ws.onclose = () => { if (!stopped) { setOnline(false); retry = setTimeout(open, 1200); } };
    };
    open();
    addEventListener("message", player.receive);
    return () => { stopped = true; clearTimeout(retry); socket.current?.close(); removeEventListener("message", player.receive); };
  }, [player]);

  const command = (text: string, source: "typed" | "voice") => send({ type: "command", id: crypto.randomUUID().slice(0, 8), text, source });
  const voice = useVoice((t) => command(t, "voice"), (text) => dispatch({ type: "notice", text }));

  useEffect(() => {
    if (!state.notice) return;
    const t = setTimeout(() => dispatch({ type: "notice.close" }), 8000);
    return () => clearTimeout(t);
  }, [state.notice]);
  // Only that card's own changes count: news arriving elsewhere must not move the page.
  const changed = state.latest ? state.cards[state.latest] : undefined;
  useEffect(() => {
    if (state.latest) document.querySelector(`[data-card="${CSS.escape(state.latest)}"]`)?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [state.latest, changed]);

  const cards = Object.values(state.cards).sort((a, b) => a.order - b.order);
  const p = state.proposal;
  // Signing in somewhere comes back here.
  const [settings, setSettings] = useState(() => location.hash === "#connections");
  useEffect(() => { if (location.hash === "#connections") history.replaceState(null, "", location.pathname); }, []);
  const act = (cardId: string, action: string, params: Record<string, unknown>) => {
    if (action !== "open") return send({ type: "action", cardId, action, params });
    // A site to go to, or something with a full-window view here.
    if (params.url) openWindow(String(params.url), { left: screenX, top: screenY, width: outerWidth, height: outerHeight });
    else dispatch({ type: "view", view: { cardId, id: String(params.id) } });
    send({ type: "seen", cardId });
  };
  /** Takes a finished card off the page. The ones after it slide into place. */
  const gone = (cardId: string) => {
    const go = () => dispatch({ type: "gone", cardId });
    // Under a video or a paper there's nothing to see, and the cards would show through.
    if (!state.cards[cardId] || document.querySelector(".view") || !document.startViewTransition || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) go();
    else document.startViewTransition(() => flushSync(go));
  };
  const view = (c: CardState, dismissText?: string, close?: () => void) => <CardView key={c.cardId} card={c} player={player} linked={linked === c.cardId} leaving={c.cardId in state.leaving} dismissText={dismissText} onAction={(a, params) => act(c.cardId, a, params)} onDismiss={c.spec ? close ?? (() => (c.cardId in state.leaving ? gone(c.cardId) : send({ type: "dismiss", cardId: c.cardId }))) : undefined} />;

  // Following a line of the inbox brings its card into view and marks it for a moment.
  const [linked, setLinked] = useState<string | null>(null);
  useEffect(() => {
    if (!linked) return;
    const t = setTimeout(() => setLinked(null), 1600);
    return () => clearTimeout(t);
  }, [linked]);
  const follow = (cardId: string) => {
    setLinked(cardId);
    document.querySelector(`[data-card="${CSS.escape(cardId)}"]`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // A card with nothing to press has done its job once it's been looked at.
    if (readOnly(state.cards[cardId])) send({ type: "seen", cardId });
  };

  const inbox = useRef<HTMLElement>(null);
  const [past, setPast] = useState(false);
  const answer = (cardId: string, change: boolean) => send({ type: "inbox.answer", cardId, change });

  // What fills the window: a playing video, or whatever was opened. Everything else is a block on the page.
  const video = cards.find((c) => c.spec?.elements.body?.props.playing === true);
  // What was said about it stays right under it.
  const said = video ? cards.find((c) => c.cardId === "video-answer" && (c.pending || c.spec?.elements.card?.props.label === `Video · ${video.spec!.elements.body!.props.title}`)) : undefined;
  // Opening something else puts the video back.
  useEffect(() => { if (video && state.view) send({ type: "action", cardId: video.cardId, action: "close", params: {} }); }, [state.view]);
  const opened = !video && state.view ? state.cards[state.view.cardId] : undefined;
  const body = opened?.spec?.elements.body;
  const label = String(opened?.spec?.elements.card?.props.label ?? "");
  const close = () => dispatch({ type: "view", view: null });
  const papers = body?.type === "Papers" ? (body.props.papers as PaperRef[]) : [];
  const paper = papers.find((x) => x.id === state.view?.id) ?? papers[0];
  const reading = paper?.id;
  useEffect(() => { if (reading && state.ready && !(reading in state.frames)) send({ type: "paper.look", paperId: reading }); }, [reading, state.ready]);
  const full = video ? (
    <View bare label="" title="Now playing" onClose={() => act(video.cardId, "close", {})}>
      <div className="theatre">{view(video, "Close video", () => act(video.cardId, "close", {}))}</div>
      {said && <div className="page said">{view(said)}</div>}
    </View>
  ) : paper ? <Reader key={paper.id} label={label} paper={paper} read={state.frames[paper.id]} notion={state.setup?.notion.page ?? null} onSave={send} onConnect={() => { close(); setSettings(true); }} onClose={close} /> : settings && state.setup ? <Connections setup={state.setup} pages={state.pages} onSend={send} onClose={() => setSettings(false)} /> : null;
  // The question bar stays for a video, where you can ask about it. A paper gets the whole window.
  const talk = !full || !!video;
  return (
    <>
      <div inert={!!full}>
        <Side tasks={state.tasks} />
        <main className="shell">
          <header className="page page-head">
            <Logo />
            <time className="small muted">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</time>
          </header>
          <div className="page">
            <Inbox ref={inbox} items={state.inbox} leaving={state.leaving} finished={state.finished} past={past} onPast={setPast} cards={state.cards} ready={state.ready} onFollow={follow} onAnswer={answer} onSettings={() => setSettings(true)} />
            <Columns>{cards.filter((c) => c !== video && c !== said).map((c) => view(c))}</Columns>
          </div>
        </main>
      </div>
      {full}
      {Object.values(state.leaving).map((l) => <Later key={`${l.cardId} ${l.at}`} ms={l.stay} then={() => gone(l.cardId)} />)}
      <Peek ready={state.ready} items={state.inbox} cards={state.cards} inbox={inbox} covered={!!full || past} onAnswer={answer} onFollow={(cardId) => { close(); setSettings(false); setPast(false); if (video) act(video.cardId, "close", {}); requestAnimationFrame(() => follow(cardId)); }} />
      {DevPanel && <Suspense>{state.ready && <DevPanel trials={state.trials} onTry={(id) => send({ type: "simulate", id })} />}</Suspense>}
      <div className="dock" data-over={!!full}>
        {(!online || state.notice) && (
          <div className={`notice paper small${online ? "" : " fixed"}`} role="status">{!online ? "Reconnecting to the agent. Check that npm run dev is running." : state.notice}
            {online && <button className="icon-btn" aria-label="Close" onClick={() => dispatch({ type: "notice.close" })}><X strokeWidth={1.5} /></button>}</div>
        )}
        {online && !state.notice && state.setup && !state.setup.openrouter && <div className="notice paper fixed small">No OpenRouter key yet, so only the demo requests work</div>}
        {p && <ApprovalBar proposal={p} onApprove={() => send({ type: "approve", proposalId: p.proposalId })} onCancel={() => send({ type: "cancel", proposalId: p.proposalId })} />}
        {talk && <CommandBar listening={voice.listening} transcript={voice.transcript} level={voice.level} onSubmit={(t) => command(t, "typed")} onTalk={voice.start} onRelease={voice.stop} />}
      </div>
    </>
  );
}
