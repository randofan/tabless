import type { CardState, Colour, InboxItem, TaskState } from "@tabless/contracts";
import { assemble, type Block, type Row, type Widget } from "@tabless/compose";
import { mockParcel, studioClasses, WATCHED_CLASS } from "@tabless/fixtures";
import { CardView } from "./cards/registry.tsx";
import { CommandBar } from "./command-bar/CommandBar.tsx";
import { PeekLine } from "./Peek.tsx";
import { ApprovalBar } from "./ApprovalBar.tsx";
import { Steps } from "./side/Side.tsx";
import { Columns } from "./App.tsx";
import { Logo } from "./Logo.tsx";
import { Inbox } from "./Inbox.tsx";
import { Notion } from "./views/Connections.tsx";

const { number: _, status, events, ...parcel } = mockParcel;
const thursday: Row[] = studioClasses().filter((c) => c.day === "Thursday").map((c) => {
  const [figure, unit] = c.time.split(" "), left = c.id === WATCHED_CLASS ? 1 : c.capacity - c.booked;
  return { id: c.id, figure, unit, main: c.name, detail: `Thu with ${c.instructor}, $${c.price}`, places: { open: left, of: c.capacity }, note: `${left} left`, strong: left <= 2, picked: c.id === WATCHED_CLASS, button: { text: "Book", label: `Book ${c.time}`, action: "book", params: { classId: c.id } } };
});
const chapters = [{ title: "Intro", seconds: 0 }, { title: "Design", seconds: 74 }, { title: "Battery", seconds: 522 }, { title: "Verdict", seconds: 590 }];
const chip = (seconds: number, chip: string) => ({ chip, label: `Play from ${chip}`, action: "seek", params: { seconds } });
const table = (id: string, figure: string, main: string, detail: string, free: boolean, picked = false): Row => ({ id, figure, unit: "pm", main, detail, note: free ? "Table for 2" : "Taken", picked, button: { text: free ? "Book" : "Taken", action: "book", params: { tableId: id }, off: !free } });
const route = (from = 0): Block => ({ type: "Timeline", events: events.slice(from) });

/** What sources hand over. "plain" and "message" have no source yet: they show what a new one gets. */
export const samples: Record<string, Widget & { colour: Colour }> = {
  timeline: { colour: "amber", label: "Parcelway · Headphones", title: "Arrived Thursday, 2:14 pm", status: { tone: "good", word: status }, blocks: [route()], data: parcel },
  delayed: { colour: "amber", label: "Parcelway · Headphones", title: "Running a day late", status: { tone: "warning", word: "Delayed" }, blocks: [route(2)] },
  failed: { colour: "amber", label: "Parcelway · Headphones", title: "Sent back to the shop", status: { tone: "critical", word: "Returned" }, blocks: [{ type: "Stat", value: "Reno", caption: "Last seen" }, route(2)] },
  rows: { colour: "rose", label: "Alder Pilates · Classes", title: "Spot opened Thursday 7:00 pm", blocks: [{ type: "Rows", rows: thursday }] },
  tables: { colour: "lilac", label: "Tableside · Tables", title: "Friday tables for two", blocks: [{ type: "Rows", rows: [table("a", "6:00", "Saffron Yard", "Fri, Persian in Uptown", true, true), table("b", "7:30", "Osteria Lume", "Fri, Italian in Rockridge", false)] }] },
  facts: { colour: "rose", label: "Alder Pilates · Classes", title: "You're booked for Thursday 7:00 pm", status: { tone: "good", word: "Booked" }, blocks: [{ type: "Facts", facts: [{ label: "Reformer pilates", value: "Thursday 7:00 pm" }, { label: "Price", value: "$32" }, { label: "Confirmation", value: "AP-4821" }] }] },
  message: { colour: "gray", label: "Mail · Sam", title: "Dinner moved to eight", blocks: [{ type: "Prose", parts: [{ text: "The restaurant called, so it's eight instead of seven. Can you still make it?" }] }, { type: "Field", label: "Reply to Sam", button: "Send", action: "reply", params: {} }] },
  plain: { colour: "gray", label: "Library · Loans", title: "Two books due Friday", data: { branch: "Main library", renewalsLeft: 2, books: [{ id: "1", title: "Piranesi", author: "Susanna Clarke", date: "Friday" }, { id: "2", title: "The Overstory", author: "Richard Powers", date: "Friday" }] } },
  answer: { colour: "coral", label: "Video · Phone review", title: "Battery lasts about two days", blocks: [{ type: "Prose", parts: [{ text: "He gets about two days of normal use" }, chip(522, "8:42"), { text: " and says fast charging is the weak spot" }, chip(665, "11:05"), { text: "." }] }] },
  open: { colour: "sky", label: "𝕏", title: "Time for your daily scroll", blocks: [{ type: "Buttons", buttons: [{ text: "Start scrolling", action: "open", params: { url: "https://x.com/home" } }] }] },
  papers: { colour: "sage", label: "Papers", title: "Pick up where you left off", blocks: [{ type: "Papers", papers: [{ id: "1706.03762", title: "Attention Is All You Need", source: "arxiv.org", url: "https://arxiv.org/pdf/1706.03762", started: true }, { id: "2402.08954", title: "HTML papers on arXiv", source: "arxiv.org", url: "https://arxiv.org/abs/2402.08954", started: true }, { id: "1810.04805", title: "BERT", source: "arxiv.org", url: "https://arxiv.org/abs/1810.04805", started: true }] }] },
  video: { colour: "coral", label: "YouTube · Blender", title: "Big Buck Bunny", blocks: [{ type: "Video", videoId: "aqz-KE-bpKQ", title: "Big Buck Bunny", start: 0, playing: false, duration: 634, chapters }] },
  image: { colour: "gray", label: "Photos · Album", title: "One new picture", blocks: [{ type: "Image", src: "https://i.ytimg.com/vi/aqz-KE-bpKQ/hq720.jpg", alt: "A white rabbit in a meadow" }] },
};
/** A sample as the agent would send it. */
export const sample = (id: string, pending: string | null = null): CardState => ({ cardId: id, colour: samples[id]!.colour, spec: assemble(samples[id]!), pending, order: 0 });
const inbox: InboxItem[] = [
  { cardId: "rows", source: "Alder Pilates", colour: "rose", text: "A spot opened Thursday 7:00 pm", detail: "Reformer pilates with Priya, $32, 1 left", done: false, newAt: Date.now(), choice: { question: "Take this instead of Friday 7:30 am?", keep: "Keep Friday", change: "Switch to Thursday" } },
  { cardId: "video", source: "YouTube", colour: "coral", text: "Blender posted a new video", detail: "Big Buck Bunny", done: false, newAt: null, choice: null },
  { cardId: "papers", source: "Papers", colour: "sage", text: "Time to read a paper", detail: "Attention Is All You Need", done: false, newAt: null, choice: null },
  { cardId: "open", source: "𝕏", colour: "sky", text: "It's time for your daily scroll of 𝕏", detail: "The timeline won't scroll itself", done: false, newAt: null, choice: null },
  { cardId: "timeline", source: "Parcelway", colour: "amber", text: "Your headphones were delivered", detail: "Front door, Thursday, December 3 at 2:14 pm", done: true, newAt: null, choice: null },
];
const task: TaskState = {
  taskId: "t", request: "did my headphones arrive?", colour: "amber", status: "running", background: false, startedAt: 0, pages: [],
  steps: [{ taskId: "t", pageId: null, label: "Opening ups.com" }, { taskId: "t", pageId: null, label: "Adding tools to page" }, { taskId: "t", pageId: null, label: "Reading tracking status", tool: "track_package", args: "1Z…" }],
};
const none = () => {};
const reading = { title: "Reading list", url: "https://www.notion.so/" };
const found = ["Reading list", "Papers, 2026", "Research notes"].map((title, n) => ({ id: String(n), title, url: "https://www.notion.so/" }));
const notion = { on: true, workspace: "Home", page: null, papers: 0 };
const connections = [
  ["Not connected", { ...notion, on: false }, null],
  ["Picking a page", notion, { type: "notion.pages", query: "reading", pages: found, problem: null }],
  ["Connected", { ...notion, page: reading, papers: 42 }, null],
] as const;


/** Every component in every state. Review it, reduced motion included, after changing the design system. */
export function Design() {
  const view = (c: CardState) => <CardView key={c.cardId + c.pending} card={c} player={null} onAction={none} onDismiss={none} />;
  const playing = structuredClone(sample("video"));
  Object.assign(playing.spec!.elements.body!.props, { playing: true, start: 80 });
  const bar = { keys: false, onSubmit: none, onTalk: none, onRelease: none };
  return (
    <main className="shell">
      <header className="page page-head"><Logo /><h1 className="body">Design</h1></header>
      <section className="theatre"><CardView card={playing} player={null} onAction={none} onDismiss={none} dismissText="Close video" /></section>
      <div className="page">
        <Inbox items={inbox} cards={Object.fromEntries(inbox.map((i, n) => [i.cardId, { ...sample(i.cardId), order: n }]))} onFollow={none} onAnswer={none} onSettings={none} />
        <Columns>
          {[
            ...["rows", "video", "papers", "open", "tables", "timeline", "message", "answer", "delayed", "facts", "failed", "plain", "image"].map((k) => view(sample(k))),
            view(sample("timeline", "Checking your package")),
            view({ cardId: "skeleton", colour: "gray", spec: null, pending: "did my headphones arrive?", order: 0 }),
            <CommandBar key="bar" {...bar} listening={false} transcript="" level={0} />,
            <CommandBar key="voice" {...bar} listening transcript="play the new video and skip to the review" level={0.7} />,
            <ApprovalBar key="approval" focus={false} onApprove={none} onCancel={none} proposal={{ proposalId: "p", cardId: "rows", question: "Book this class?", fields: [{ label: "Class", value: "Reformer pilates" }, { label: "When", value: "Thursday 7:00 pm" }, { label: "Price", value: "$32" }] }} />,
            <div key="steps" className="card"><Steps task={task} /><Steps task={{ ...task, status: "failed", steps: [...task.steps.slice(0, 1), { taskId: "t", pageId: null, label: "ups.com didn't load", failed: true }] }} /></div>,
          ]}
        </Columns>
      </div>
      <div className="page peeks">{[inbox[0]!, { ...inbox[1]!, newAt: 1 }].map((i) => <PeekLine key={i.cardId} item={i} onFollow={none} onAnswer={none} onClose={none} />)}</div>
      <div className="page connections">
        <ul>{connections.map(([name, n, pages]) => <li key={name} data-site="sage"><div><h3 className="title">Notion</h3><p className="small muted">{name}</p></div><div className="body"><Notion notion={n} pages={pages && { ...pages, pages: [...pages.pages] }} onSend={() => false} /></div></li>)}</ul>
      </div>
    </main>
  );
}
