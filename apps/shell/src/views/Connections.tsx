import { useState, type FormEvent, type ReactNode } from "react";
import type { Colour, Connection, Setup, ToAgent, ToShell } from "@tabless/contracts";
import { View } from "./View.tsx";

const Out = ({ to, children }: { to: string; children: ReactNode }) => <a className="link" href={to} target="_blank" rel="noreferrer">{children}</a>;
type Send = (m: ToAgent) => boolean;
type Pages = Extract<ToShell, { type: "notion.pages" }> | null;
interface Row { name: string; colour: Colour; state: string; does: ReactNode; change?: ReactNode; source?: Connection }

/** Leaves for the other site to sign in, which comes back to this page. */
const Connect = ({ to, name }: { to: "notion" | "openrouter"; name: string }) => <a className="btn btn-secondary button" href={`http://localhost:${__PORTS__.agent}/connect/${to}`}>Connect {name}</a>;

function Ask({ label, hint, button, onAsk }: { label: string; hint: string; button: string; onAsk: (text: string) => void }) {
  const [text, setText] = useState("");
  const ask = (e: FormEvent) => { e.preventDefault(); if (text.trim()) onAsk(text.trim()); };
  return (
    <form className="choices" onSubmit={ask}>
      <label className="search"><input type="text" className="body" value={text} onChange={(e) => setText(e.target.value)} placeholder={hint} aria-label={label} maxLength={300} autoComplete="off" spellCheck={false} /></label>
      <button className="btn btn-secondary button" disabled={!text.trim()}>{button}</button>
    </form>
  );
}

export function Notion({ notion, pages, onSend }: { notion: Setup["notion"]; pages: Pages; onSend: Send }) {
  const [picking, setPicking] = useState(false);
  const [asked, setAsked] = useState(pages?.query ?? "");
  if (!notion.on) return <div className="choices"><Connect to="notion" name="Notion" /></div>;
  const leave = <button className="link" onClick={() => onSend({ type: "disconnect", source: "notion" })}>Disconnect</button>;
  if (notion.page && !picking) {
    return (
      <>
        <p className="muted">Your reading list is <Out to={notion.page.url}>{notion.page.title}</Out>{notion.papers > 0 && `, with ${notion.papers} ${notion.papers === 1 ? "paper" : "papers"}`}.</p>
        <div className="choices">
          <button className="link" onClick={() => setPicking(true)}>Choose another page</button>
          <button className="link" onClick={() => onSend({ type: "notion.refresh" })}>Read it again</button>
          {leave}
        </div>
      </>
    );
  }
  const found = pages && pages.query === asked ? pages : null;
  return (
    <>
      <p className="muted">Now pick the page your reading list is on. Each paper is a heading with its link on the next line, and your notes are the bullets under it.</p>
      <Ask label="Find your reading list" hint="Search your pages, or paste a link" button="Find" onAsk={(query) => { if (onSend({ type: "notion.pages", query })) setAsked(query); }} />
      <p className="muted" role="status">{asked && !found ? "Looking" : found?.problem ?? ""}</p>
      {!!found?.pages.length && <ul className="pages" aria-label="Pages">{found.pages.map((page) => <li key={page.id}><button onClick={() => { if (onSend({ type: "notion.page", page })) { setPicking(false); setAsked(""); } }}>{page.title}</button></li>)}</ul>}
      <div className="choices">{notion.page && <button className="link" onClick={() => setPicking(false)}>Keep {notion.page.title}</button>}{leave}</div>
    </>
  );
}

/** Where things come from, whether each is on, and how to change it. It never shows or takes a key. */
export function Connections({ setup, pages, onSend, onClose }: { setup: Setup; pages: Pages; onSend: Send; onClose: () => void }) {
  const { notion, openrouter } = setup;
  const rows: Row[] = [
    {
      name: "Notion", colour: "sage", source: "notion", state: !notion.on ? "Not connected" : notion.workspace ? `Connected to ${notion.workspace}` : "Connected",
      does: "Your papers come from one page there, and Save to Notion adds your notes to it. Tabless reads and adds, and never changes or deletes what's there.",
      change: <Notion notion={notion} pages={pages} onSend={onSend} />,
    },
    {
      name: "OpenRouter", colour: "gray", source: "openrouter", state: openrouter ? "Connected" : "Not connected",
      does: "The models that understand requests in your own words and write answers. Your papers and notes are never sent to them.",
      change: openrouter === "signed in" ? <div className="choices"><button className="link" onClick={() => onSend({ type: "disconnect", source: "openrouter" })}>Disconnect</button><Out to="https://openrouter.ai/settings/keys">See its key and spending</Out></div>
        : openrouter ? <p className="muted">With the key in <code>.dev.vars</code>.</p>
        : <div className="choices"><Connect to="openrouter" name="OpenRouter" /></div>,
    },
    {
      name: "YouTube", colour: "coral", source: "youtube", state: `Following ${setup.channel}`, does: "Offers the newest video from one channel, and a few picked ones. All read from YouTube's public pages in the hidden browser, with no sign-in or key.",
      change: <Ask label="Channel to follow" hint="A channel's link, or @name" button="Follow" onAsk={(text) => onSend({ type: "channel", text })} />,
    },
    { name: "𝕏", colour: "sky", state: "Opens in Chrome", does: "Start scrolling opens x.com in its own window, with whatever sign-in Chrome has. Tabless can't see what's there." },
    { name: setup.carrier, colour: "amber", state: setup.tracking ? "On" : "Sample", does: setup.tracking ? "Follows your package on the carrier's own site, in the hidden browser." : "A made-up carrier with a made-up package, so there's something to track.", change: setup.tracking ? undefined : <p className="muted">To follow a UPS package, set <code>DEMO_TRACKING_NUMBER</code> in <code>.dev.vars</code> and restart. UPS often turns the hidden browser away.</p> },
    { name: "Alder Pilates", colour: "rose", state: "Sample", does: "A made-up studio that runs on this computer. Nothing you book there is real." },
    { name: "Tableside", colour: "lilac", state: "Sample", does: "Made-up restaurants that run on this computer. Nothing you book there is real." },
  ];
  return (
    <View label="Settings" title="Connections" onClose={onClose}>
      <div className="page connections">
        <p className="body">What Tabless can reach. You sign in on each site's own page, and what it gives Tabless stays on this computer.</p>
        <ul>
          {rows.map((r) => (
            <li key={r.name} data-site={r.colour}>
              <div><h3 className="title">{r.name}</h3><p className="small muted">{r.state}</p></div>
              <div className="body"><p>{r.does}</p>{r.change}{r.source && setup.problem?.source === r.source && <p className="wrong" role="alert">{setup.problem.text}.</p>}</div>
            </li>
          ))}
        </ul>
      </div>
    </View>
  );
}
