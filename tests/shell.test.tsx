import { byDay } from "../apps/shell/src/Inbox.tsx";
import { Peek } from "../apps/shell/src/Peek.tsx";
import { ToAgent, type Setup } from "@tabless/contracts";
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CardState, TaskState } from "@tabless/contracts";
import { App } from "../apps/shell/src/App.tsx";
import { sample, samples } from "../apps/shell/src/Design.tsx";
import { PlayerHost } from "../apps/shell/src/player-host/host.ts";

class FakeSocket {
  static OPEN = 1; static last: FakeSocket;
  readyState = 1; sent: any[] = []; onopen?: () => void; onmessage?: (e: { data: string }) => void; onclose?: () => void;
  constructor() { FakeSocket.last = this; }
  send(s: string) { this.sent.push(JSON.parse(s)); }
  close() {}
  get(m: object) { act(() => this.onmessage?.({ data: JSON.stringify(m) })); }
}
class FakeSpeech {
  static last: FakeSpeech; onresult?: (e: any) => void; onend?: () => void;
  constructor() { FakeSpeech.last = this; }
  start() {} abort() {} stop() { this.onend?.(); }
}
const setup: Setup = { openrouter: "file", tracking: true, carrier: "UPS", model: "m", notion: { on: true, workspace: "Home", page: { title: "Reading", url: "https://www.notion.so/r" }, papers: 3 }, channel: "Marques", problem: null };
const card = (k: string) => sample(k);
const task = (o: Partial<TaskState> = {}): TaskState => ({ taskId: "t", request: "did my headphones arrive?", colour: "amber", status: "running", background: false, startedAt: 0, steps: [], pages: [], ...o });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket); vi.stubGlobal("matchMedia", () => ({ matches: true })); vi.stubGlobal("webkitSpeechRecognition", FakeSpeech);
  vi.stubGlobal("CSS", { escape: (s: string) => s }); vi.stubGlobal("localStorage", {});
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const open = (cards: CardState[] = []) => { render(<App />); const s = FakeSocket.last; s.get({ type: "snapshot", cards, tasks: [], proposals: [], inbox: [], finished: [], setup, trials: [] }); return s; };

describe("shell", () => {
  it("renders every card from its spec", () => {
    open(Object.keys(samples).map(card));
    for (const s of Object.values(samples)) expect(screen.getAllByText(s.title).length).toBeGreaterThan(0);
  });
  it("offers a new video, fills the window with it while it plays, and lets it go", () => {
    const media = { ...card("video"), cardId: "video" };
    const s = open([media, card("rows")]);
    const view = () => document.querySelector(".view");
    expect(document.querySelector(".offer")).toBeTruthy();
    expect(view()).toBeNull();
    expect(document.querySelector("iframe")).toBeNull();
    const playing = structuredClone(media);
    playing.spec!.elements.body!.props.playing = true;
    s.get({ type: "card.upsert", card: playing });
    expect(document.querySelector(".offer")).toBeNull();
    expect(view()!.querySelector("iframe")).toBeTruthy();
    // You can still ask about a video while it plays.
    expect(screen.getByLabelText("Ask or tell me what to do")).toBeTruthy();
    fireEvent.click(screen.getByText("Close video"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    const close = { type: "action", cardId: "video", action: "close", params: {} };
    expect(s.sent).toEqual([close, close]);
    s.get({ type: "card.upsert", card: media });
    expect(view()).toBeNull();
  });
  it("opens X in a window of its own", () => {
    const opened = vi.fn(); vi.stubGlobal("open", opened);
    const s = open([{ ...card("open"), cardId: "x" }]);
    fireEvent.click(screen.getByText("Start scrolling"));
    expect(opened).toHaveBeenCalledWith("https://x.com/home", "_blank", expect.stringContaining("noopener"));
    expect(s.sent).toEqual([{ type: "seen", cardId: "x" }]);
    expect(document.querySelector(".view")).toBeNull();
  });
  it("shows one paper with the next fading out, opens to three, and searches all of them", () => {
    const c = structuredClone(card("papers")), body = c.spec!.elements.body!;
    const paper = (id: string, title: string, started: boolean) => ({ id, title, started, source: "a.b", url: "https://a.b" });
    body.props.papers = [...["One", "Two", "Three", "Four"].map((t) => paper(t, t, true)), paper("ocs", "Optical Circuit Switches", false), paper("sw", "Switches", false)];
    open([{ ...c, cardId: "paper" }]);
    const rows = () => [...document.querySelectorAll(".papers li")].map((r) => r.querySelector(".paper-title")!.textContent + (r.getAttribute("data-peek") === "true" ? " (faded)" : ""));
    const type = (value: string) => fireEvent.change(screen.getByLabelText("Search papers"), { target: { value } });
    expect(rows()).toEqual(["One", "Two (faded)"]);
    fireEvent.click(screen.getByText("Show more"));
    expect(rows()).toEqual(["One", "Two", "Three"]);
    fireEvent.click(screen.getByText("Show less"));
    type("circuit"); expect(rows()).toEqual(["Optical Circuit Switches"]);
    type("SWITCH opt"); expect(rows()).toEqual(["Optical Circuit Switches"]);
    type("o"); expect(rows()).toHaveLength(2);
    type("zebra"); expect(document.querySelector(".none")!.textContent).toBe("No papers match “zebra”");
    type(""); expect(rows()).toEqual(["One", "Two (faded)"]);
  });
  it("connects Notion, then picks the page the papers are on", () => {
    const s = open([]), at = (notion: Partial<Setup["notion"]>, problem: Setup["problem"] = null) => s.get({ type: "setup", setup: { ...setup, notion: { ...setup.notion, ...notion }, problem } });
    fireEvent.click(screen.getByText("Set up connections"));
    at({ on: false, page: null }, { source: "notion", text: "Notion wasn't connected" });
    expect(screen.getByText("Connect Notion").getAttribute("href")).toMatch(/^http:\/\/localhost:\d+\/connect\/notion$/);
    expect(screen.getByRole("alert").textContent).toBe("Notion wasn't connected.");
    at({ page: null });
    fireEvent.change(screen.getByLabelText("Find your reading list"), { target: { value: "papers" } });
    fireEvent.click(screen.getByText("Find"));
    expect(ToAgent.parse(s.sent.at(-1))).toEqual({ type: "notion.pages", query: "papers" });
    const page = { id: "1", title: "My papers", url: "https://www.notion.so/1" };
    // An answer to an older search is left out.
    s.get({ type: "notion.pages", query: "pap", pages: [{ ...page, title: "Old" }], problem: null });
    expect(screen.queryByText("Old")).toBeNull();
    s.get({ type: "notion.pages", query: "papers", pages: [page], problem: null });
    fireEvent.click(screen.getByText("My papers"));
    expect(ToAgent.parse(s.sent.at(-1))).toEqual({ type: "notion.page", page });
    at({ page, papers: 12 });
    expect(document.querySelector(".view")!.textContent).toContain("My papers, with 12 papers");
    fireEvent.change(screen.getByLabelText("Channel to follow"), { target: { value: "@veritasium" } });
    fireEvent.click(screen.getByText("Follow"));
    expect(ToAgent.parse(s.sent.at(-1))).toEqual({ type: "channel", text: "@veritasium" });
    fireEvent.click(screen.getByText("Disconnect"));
    expect(ToAgent.parse(s.sent.at(-1))).toEqual({ type: "disconnect", source: "notion" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.querySelector(".view")).toBeNull();
    fireEvent.click(screen.getByLabelText("Settings"));
    expect(document.querySelector(".view")).not.toBeNull();
  });
  it("takes notes as bullets, keeps them, and saves them to Notion once", () => {
    const kept: Record<string, string> = {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
    const s = open([{ ...card("papers"), cardId: "paper" }]);
    const read = () => fireEvent.click(screen.getAllByText("Read")[1]!);
    const notes = () => [...document.querySelectorAll<HTMLTextAreaElement>(".points textarea")];
    read();
    const look = s.sent.at(-1) as Extract<ToAgent, { type: "paper.look" }>;
    expect(ToAgent.parse(look).type).toBe("paper.look");
    expect(document.querySelector(".reader iframe")).toBeNull();
    s.get({ type: "paper.look", paperId: look.paperId, read: "https://arxiv.org/pdf/2402.08954" });
    expect(document.querySelector<HTMLIFrameElement>("iframe.reader-page")!.src).toMatch(/^https:\/\/arxiv\.org\/pdf\/2402\.08954#/);
    fireEvent.change(notes()[0]!, { target: { value: "a claim, a doubt" } });
    notes()[0]!.setSelectionRange(7, 7);
    fireEvent.keyDown(notes()[0]!, { key: "Enter" });
    expect(notes().map((n) => n.value)).toEqual(["a claim", ", a doubt"]);
    fireEvent.change(notes()[1]!, { target: { value: "a doubt" } });
    fireEvent.paste(notes()[1]!, { clipboardData: { getData: () => "- x\n\n* y" } });
    expect(notes()).toHaveLength(3);
    fireEvent.click(screen.getByText("Close")); read();
    expect(notes()).toHaveLength(3);
    // Nothing leaves this browser until Save to Notion is pressed.
    expect(JSON.stringify(s.sent)).not.toContain("a claim");
    fireEvent.click(screen.getByText("Save to Notion"));
    const sent = s.sent.at(-1) as Extract<ToAgent, { type: "notes.save" }>;
    expect(ToAgent.parse(sent)).toMatchObject({ type: "notes.save", url: "https://arxiv.org/abs/2402.08954", points: [{ text: "a claim" }, {}, {}] });
    // The answer counts even if the paper was closed before it came.
    fireEvent.click(screen.getByText("Close"));
    s.get({ type: "notes.saved", paperId: sent.paperId, pointIds: sent.points.map((p) => p.id), said: "Saved to Notion" });
    read();
    expect(document.querySelectorAll('[aria-label="In Notion"] li')).toHaveLength(3);
    expect(notes().map((n) => n.value)).toEqual([""]);
    const before = s.sent.length;
    fireEvent.click(screen.getByText("Save to Notion"));
    expect(s.sent).toHaveLength(before);
    expect(screen.getByText("Nothing new to save")).toBeTruthy();
  });
  it("sends a typed command", () => {
    const s = open();
    const box = screen.getByLabelText("Ask or tell me what to do");
    fireEvent.change(box, { target: { value: "did my headphones arrive?" } });
    fireEvent.submit(box);
    expect(s.sent[0]).toMatchObject({ type: "command", source: "typed", text: "did my headphones arrive?" });
  });
  it("shows a running task as a live tab, and moves nothing else", () => {
    const s = open();
    s.get({ type: "task.start", task: task() });
    expect(document.querySelector(".tab")).toBeNull();
    s.get({ type: "task.step", step: { taskId: "t", pageId: null, label: "Opening ups.com" } });
    const tab = document.querySelector(".tab")!;
    expect([tab.getAttribute("data-live"), tab.getAttribute("data-out")]).toEqual(["true", "false"]);
    fireEvent.pointerEnter(tab);
    expect(tab.querySelector(".steps")!.textContent).toContain("Opening ups.com");
    s.get({ type: "task.page", taskId: "t", page: { pageId: "p", url: "ups.com", title: "", frame: null, open: true } });
    s.get({ type: "task.status", taskId: "t", status: "failed" });
    expect(tab.getAttribute("data-live")).toBe("false");
  });
  it("sends book from a card and approve from the approval bar", () => {
    const s = open([card("rows")]);
    fireEvent.click(screen.getByLabelText("Book 7:00 pm"));
    expect(s.sent[0]).toMatchObject({ type: "action", action: "book", params: { classId: "thu-1900-reformer" } });
    s.get({ type: "proposal", proposal: { proposalId: "p", cardId: "rows", question: "Book this class?", fields: [{ label: "Price", value: "$32" }] } });
    const approve = screen.getByText("Approve");
    expect(document.activeElement).toBe(approve);
    fireEvent.click(approve);
    expect(s.sent[1]).toEqual({ type: "approve", proposalId: "p" });
  });
  it("puts what just arrived first in the inbox, and answers it there", () => {
    const s = open([{ ...card("timeline"), cardId: "package", order: 1 }, { ...card("rows"), cardId: "class", order: 2 }]);
    const old = { cardId: "package", source: "UPS", colour: "rose" as const, text: "Delivered", detail: "", done: false, newAt: null, choice: null };
    const line = { cardId: "class", source: "Alder Pilates", colour: "rose" as const, text: "A spot opened Thursday 7:00 pm", detail: "1 left", done: false, newAt: Date.now(), choice: { question: "Take this instead of Friday 7:30 am?", keep: "Keep Friday", change: "Switch to Thursday" } };
    s.get({ type: "inbox", inbox: [old, line] });
    const first = document.querySelector(".inbox li")!;
    expect(first.textContent).toContain("A spot opened Thursday 7:00 pm");
    expect(first.textContent).toContain("Just now");
    // The inbox is in sight, so nothing drops in over it.
    expect(document.querySelector(".peek-line")).toBeNull();
    fireEvent.click(screen.getByText("Switch to Thursday"));
    expect(s.sent).toEqual([{ type: "inbox.answer", cardId: "class", change: true }]);
  });
  it("shows the line on its own only while the inbox is out of sight", () => {
    const item = { cardId: "class", source: "Alder Pilates", colour: "rose" as const, text: "A spot opened", detail: "1 left", done: false, newAt: 1, choice: null };
    const cards = { class: { ...card("rows"), cardId: "class" } }, inbox = { current: null }, went: string[] = [];
    const at = (items: (typeof item | (Omit<typeof item, "choice"> & { choice: { question: string; keep: string; change: string } }))[], covered = true) => <Peek ready items={items} cards={cards} inbox={inbox} covered={covered} onAnswer={() => {}} onFollow={(c) => went.push(c)} />;
    const peek = () => document.querySelector(".peek-line");
    const { rerender } = render(at([]));
    rerender(at([item]));
    expect(peek()).toBeTruthy();
    act(() => vi.advanceTimersByTime(10_000));
    expect(peek()).toBeNull();
    // Seen in the inbox, so covering it afterwards doesn't bring it up.
    rerender(at([{ ...item, newAt: 2 }], false)); rerender(at([{ ...item, newAt: 2 }]));
    expect(peek()).toBeNull();
    rerender(at([{ ...item, newAt: 3, choice: { question: "Take it?", keep: "Keep Friday", change: "Switch" } }]));
    act(() => vi.advanceTimersByTime(60_000));
    expect(peek()!.textContent).toContain("Take it?");
    fireEvent.click(peek()!.querySelector("a")!);
    expect([went, peek()]).toEqual([["class"], null]);
  });
  it("crosses a finished line out, then lets it and its card go", () => {
    const s = open([{ ...card("rows"), cardId: "class" }]);
    s.get({ type: "inbox", inbox: [{ cardId: "class", source: "Alder Pilates", colour: "rose" as const, text: "A spot opened", detail: "", done: false, newAt: null, choice: null }] });
    const item = { cardId: "class", source: "Alder Pilates", colour: "rose" as const, text: "You're booked", detail: "confirmation AP-1", at: Date.now() };
    s.get({ type: "finish", item });
    expect(document.querySelector('.inbox li[data-leaving="true"]')!.textContent).toContain("You're booked");
    expect(screen.getByText("You're all caught up")).toBeTruthy();
    expect(document.querySelector('[data-card="class"]')).toBeTruthy();
    act(() => vi.advanceTimersByTime(4000));
    expect(document.querySelector(".inbox li")).toBeNull();
    expect(document.querySelector('[data-card="class"]')).toBeNull();
    fireEvent.click(screen.getByText("Finished"));
    expect(document.querySelector(".finished")!.textContent).toMatch(/^TodayYou're booked confirmation AP-1\d+:\d\d [AP]M$/);
    fireEvent.click(screen.getByText("Back to inbox"));
    expect(document.querySelector(".finished")).toBeNull();
  });
  it("keeps a card that comes back while it was leaving", () => {
    const s = open([{ ...card("rows"), cardId: "class" }]);
    s.get({ type: "finish", item: { cardId: "class", source: "Alder Pilates", colour: "rose" as const, text: "Gone", detail: "", at: 1 } });
    s.get({ type: "card.upsert", card: { ...card("rows"), cardId: "class" } });
    act(() => vi.advanceTimersByTime(5000));
    expect(document.querySelector('[data-card="class"]')).toBeTruthy();
  });
  it("groups what's finished by day, newest first", () => {
    const now = new Date(2026, 11, 23, 9).getTime(), at = (d: number, h: number) => ({ cardId: `${d}-${h}`, source: "", colour: "rose" as const, text: "", detail: "", at: new Date(2026, 11, d, h).getTime() });
    expect(byDay([at(22, 23), at(23, 8), at(20, 12), at(23, 1)], now).map((d) => [d.day, d.items.map((i) => i.cardId)])).toEqual([["Today", ["23-8", "23-1"]], ["Yesterday", ["22-23"]], ["Sunday, December 20", ["20-12"]]]);
  });
  it("never moves the page for a card that came by itself", () => {
    const s = open(), moved: string[] = [], real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () { moved.push(this.getAttribute("data-card")!); };
    s.get({ type: "card.upsert", card: { ...card("rows"), cardId: "asked" } });
    s.get({ type: "card.upsert", card: { ...card("rows"), cardId: "came" }, quiet: true });
    s.get({ type: "card.upsert", card: { ...card("rows"), cardId: "asked" }, quiet: true });
    Element.prototype.scrollIntoView = real;
    expect(moved).toEqual(["asked"]);
  });
  it("sums things up in the order of the cards, and each line leads to its card", () => {
    const s = open([{ ...card("timeline"), cardId: "package", order: 2 }, { ...card("rows"), cardId: "class", order: 1 }]);
    expect(screen.getByText("You're all caught up")).toBeTruthy();
    const line = (cardId: string, text: string, done = false) => ({ cardId, source: "UPS", colour: "rose" as const, text, detail: "", done, newAt: null, choice: null });
    s.get({ type: "inbox", inbox: [line("package", "Delivered"), line("class", "A spot opened"), line("gone", "No card for this")] });
    expect([...document.querySelectorAll(".inbox a")].map((a) => a.textContent)).toEqual(["A spot opened", "Delivered"]);
    expect(screen.getByText("2 things to look at")).toBeTruthy();
    expect(document.querySelector(".inbox [role=checkbox]")).toBeNull();
    fireEvent.click(screen.getByText("A spot opened"));
    expect(document.querySelector('[data-linked="true"]')!.getAttribute("data-card")).toBe("class");
    // Reading about a parcel is all there is to do; a class still has to be booked.
    expect(s.sent).toEqual([]);
    fireEvent.click(screen.getByRole("link", { name: "Delivered" }));
    expect(s.sent).toEqual([{ type: "seen", cardId: "package" }]);
    act(() => vi.advanceTimersByTime(2000));
    expect(document.querySelector('[data-linked="true"]')).toBeNull();
  });
  it("pulls out only the tab under the pointer, with its page and steps", () => {
    const s = open();
    const page = { pageId: "p", url: "ups.com/track", title: "", frame: "data:,", open: false };
    for (const taskId of ["x", "y"]) s.get({ type: "task.start", task: task({ taskId, status: "done", background: true, pages: [page], steps: [{ taskId, pageId: "p", label: `Read ${taskId}` }] }) });
    const tabs = [...document.querySelectorAll(".tab")];
    fireEvent.pointerEnter(tabs[0]!);
    expect(tabs.map((t) => t.getAttribute("data-out"))).toEqual(["true", "false"]);
    expect(document.querySelectorAll(".peek")).toHaveLength(1);
    expect(screen.getByText("Read y")).toBeTruthy();
    expect(screen.getByAltText("Last view of ups.com/track")).toBeTruthy();
    fireEvent.pointerLeave(tabs[0]!);
    expect(document.querySelector(".peek")).toBeNull();
    // Pressing works where there's no pointer to rest.
    fireEvent.click(tabs[1]!.querySelector("button")!);
    expect(screen.getByText("Read x")).toBeTruthy();
    fireEvent.keyDown(tabs[1]!.querySelector("button")!, { key: "Escape" });
    expect(document.querySelector(".peek")).toBeNull();
  });
  it("seeks from a timestamp chip", () => {
    const s = open([card("answer")]);
    fireEvent.click(screen.getByLabelText("Play from 8:42"));
    expect(s.sent[0]).toMatchObject({ action: "seek", params: { seconds: 522 } });
  });
  it("holding Space talks, letting go sends what was heard", () => {
    const s = open();
    fireEvent.keyDown(document.body, { code: "Space" });
    act(() => FakeSpeech.last.onresult?.({ results: [[{ transcript: "play the new video" }]] }));
    expect(screen.getByText("play the new video")).toBeTruthy();
    fireEvent.keyUp(document.body, { code: "Space" });
    expect(s.sent[0]).toMatchObject({ type: "command", source: "voice", text: "play the new video" });
  });
});

it("player host runs a tool in the page and returns its result", async () => {
  vi.useRealTimers();
  const host = new PlayerHost("http://localhost:8792");
  const win = { postMessage: (m: any) => m.type === "webmcp.call" && queueMicrotask(() => host.receive({ origin: "http://localhost:8792", source: win, data: { type: "webmcp.result", callId: m.callId, result: { ok: true, result: 1 } } } as never)) };
  host.attach({ contentWindow: win } as never);
  const r = host.call("play", {});
  host.receive({ origin: "http://evil.test", source: win, data: { type: "player.ready" } } as never);
  host.receive({ origin: "http://localhost:8792", source: win, data: { type: "player.ready" } } as never);
  expect(await r).toEqual({ ok: true, result: 1 });
});
it("player host still reaches a player that was ready before the card rendered again", async () => {
  vi.useRealTimers();
  const host = new PlayerHost("http://localhost:8792");
  const reply = (data: unknown) => queueMicrotask(() => host.receive({ origin: "http://localhost:8792", source: win, data } as never));
  const win = { postMessage: (m: any) => m.type === "player.hello" ? reply({ type: "player.ready" }) : reply({ type: "webmcp.result", callId: m.callId, result: { ok: true, result: 2 } }) };
  const frame = { contentWindow: win } as never;
  host.attach(frame);
  expect(await host.call("play", {})).toEqual({ ok: true, result: 2 });
  host.attach(null); host.attach(frame);
  expect(await host.call("play", {}, 1000)).toEqual({ ok: true, result: 2 });
});
