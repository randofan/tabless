import type { Entry, Paper, ReadingList } from "../services/agent-svc/src/notion.ts";
import { channelFrom } from "../services/agent-svc/src/video.ts";
import { describe, expect, it } from "vitest";
import { SAMPLE_PAPERS, WATCHED_CLASS } from "@tabless/fixtures";
import { ToShell } from "@tabless/contracts";
import { Agent, yesOrNo } from "../services/agent-svc/src/core.ts";
import { parseTimestamps } from "../services/agent-svc/src/sources/youtube.ts";
import { planByRules, planWithModel } from "../services/agent-svc/src/planner.ts";
import type { ChatClient, ChatReply } from "@tabless/openrouter";
import { harness } from "./fakes.ts";

const reply = (text: string, calls: [string, object][] = []): ChatReply => ({ text, toolCalls: calls.map(([name, args], i) => ({ id: `c${i}`, name, args: args as never })), message: { role: "assistant", content: text } });
const script = (...replies: ChatReply[]): ChatClient & { seen: string[] } => { const seen: string[] = []; return { seen, chat: async (i) => { seen.push(JSON.stringify(i.messages)); return replies.shift()!; } }; };

const picked = (c?: Record<string, { props: Record<string, unknown> }>) => (c?.body?.props.rows as { id: string; picked?: boolean }[] | undefined)?.filter((r) => r.picked).map((r) => r.id);

describe("package scene", () => {
  it("shows its steps, then a Timeline card, then closes the page", async () => {
    const h = harness();
    await h.agent.command("1", "did my headphones arrive?");
    const steps = h.sent.filter((m) => m.type === "task.step").map((m) => m.step);
    expect(steps.map((s) => s.label)).toEqual(["Opening ups.com", "Adding tools to page", "Reading tracking status"]);
    expect(steps[2]).toMatchObject({ tool: "track_package", args: "1Z…" });
    expect(h.sent.some((m) => m.type === "task.frame")).toBe(true);
    expect(h.sent.findLast((m) => m.type === "task.status")).toMatchObject({ status: "done" });
    expect(h.card("package-headphones")?.body?.type).toBe("Timeline");
    expect(h.browser.s.open.size).toBe(0);
    for (const m of h.sent) ToShell.parse(m);
  });
  it("never sends the tracking number to the shell, the model or storage", async () => {
    const chat = script(reply("", [["track_package", { package: "headphones" }]]), reply('{"titles":{"track_package":"Your headphones arrived"},"answer":null}'));
    const h = harness({ chat });
    await h.agent.command("1", "did my headphones arrive?");
    expect(JSON.stringify([h.sent, chat.seen, [...h.db]])).not.toContain("SECRET");
    expect(h.card("package-headphones")?.card?.props.title).toBe("Your headphones arrived");
  });
  it("explains a page that doesn't load and leaves no skeleton behind", async () => {
    const h = harness();
    h.browser.s.fail = "ups.com didn't load";
    await h.agent.command("1", "track my package");
    expect(JSON.stringify(h.card("answer-1"))).toContain("ups.com didn't load");
    expect([...h.agent.cards.values()].filter((c) => c.pending)).toEqual([]);
  });
});

describe("booking scene", () => {
  it("raises one card when a spot opens, and books only after approval", async () => {
    const h = harness();
    await h.pilates.watch(WATCHED_CLASS);
    h.pass(1000); await h.agent.alarm();
    expect(h.agent.cards.size).toBe(0);
    h.browser.spot();
    h.pass(2000); await h.agent.alarm();
    const id = `class-${WATCHED_CLASS}`;
    expect(h.card(id)?.body).toMatchObject({ type: "Rows" });
    expect(picked(h.card(id))).toEqual([WATCHED_CLASS]);
    h.pass(2000); await h.agent.alarm();
    expect(h.sent.filter((m) => m.type === "card.upsert")).toHaveLength(1);

    await h.agent.action(id, "book", { classId: WATCHED_CLASS });
    expect(h.browser.s.calls).not.toContain("book_class");
    const p = h.sent.find((m) => m.type === "proposal")!.proposal;
    expect(p.fields.map((f) => f.value)).toEqual(["Reformer pilates", "Thursday 7:00 pm", "$32"]);
    await h.agent.approve(p.proposalId);
    expect(h.sent.findLast((m) => m.type === "card.upsert")!.card.spec!.elements.card!.props).toMatchObject({ title: "You're booked for Thursday 7:00 pm", status: { tone: "good", word: "Booked" } });
    await h.agent.approve(p.proposalId);
    expect(h.browser.s.calls.filter((c) => c === "book_class")).toHaveLength(1);
  });
  it("cancelling books nothing", async () => {
    const h = harness();
    await h.agent.command("1", "book the thursday 8:15 mat class");
    const p = h.sent.find((m) => m.type === "proposal")!.proposal;
    expect(p.fields[1]!.value).toBe("Thursday 8:15 pm");
    await h.agent.cancel(p.proposalId);
    await h.agent.approve(p.proposalId);
    expect(h.browser.s.calls).not.toContain("book_class");
  });
  it("won't propose a full class", async () => {
    const h = harness();
    await h.agent.command("1", "what pilates classes are on thursday");
    await h.agent.action("classes-thursday", "book", { classId: WATCHED_CLASS });
    expect(h.sent.some((m) => m.type === "proposal")).toBe(false);
    expect(h.sent.findLast((m) => m.type === "notice")).toMatchObject({ text: "This class is full." });
  });
});

describe("video scene", () => {
  it("skips to the chapter asked for", async () => {
    const h = harness();
    await h.agent.command("1", "play the new video and skip to the review");
    expect(h.player).toEqual([{ tool: "play", args: { videoId: "abcdefghijk", at: 300 } }]);
    expect(h.card("video")?.body).toMatchObject({ type: "Video", props: { playing: true, start: 300 } });
  });
  it("answers from the chapters, with chips that seek", async () => {
    const chat = script(reply("", [["ask_video", { question: "what did he say about battery?" }]]), reply('{"title":"Battery lasts two days","text":"He covers it in the review [5:00]."}'));
    const h = harness({ chat });
    await h.agent.command("1", "what did he say about battery?");
    expect(chat.seen[1]).toContain("[5:00] Full review");
    expect(h.browser.s.calls).toEqual([]);
    expect(h.card("video-answer")!.body!.props.parts).toContainEqual({ chip: "5:00", label: "Play from 5:00", action: "seek", params: { seconds: 300 } });
  });
  it("tries once more when YouTube leaves the chapters out, and never remembers an empty list", async () => {
    const h = harness();
    h.youtube.memory.video!.chapters = [];
    await h.youtube.play("play", { topic: "the review" });
    expect(h.browser.s.calls.filter((c) => c === "get_chapters")).toHaveLength(2);
    expect(JSON.stringify(h.card("video"))).toContain("can't read its chapters");
    h.browser.s.chapters = [[], [{ title: "Full review", seconds: 300 }]];
    await h.youtube.play("play", { topic: "the review" });
    expect(h.player.at(-1)).toMatchObject({ tool: "play", args: { at: 300 } });
  });
  it("highlights the class that was asked about", async () => {
    const h = harness();
    h.browser.spot();
    await h.agent.command("1", "is there room in any reformer class on Thursday?");
    expect(picked(h.card("classes-thursday"))).toEqual(["thu-1900-reformer"]);
  });
  it("finds the newest video on the channel's page, once", async () => {
    const h = harness();
    h.youtube.memory.video = null;
    await Promise.all([h.youtube.play("play", {}), h.youtube.play("play", {})]);
    expect(h.browser.s.calls.filter((c) => c === "list_videos")).toHaveLength(1);
    expect(h.player.at(-1)).toMatchObject({ tool: "play", args: { videoId: "newestvideo" } });
  });
  it("offers picked videos too, each playing from its own card", async () => {
    const h = harness();
    h.youtube.memory.video = null;
    await h.agent.warm();
    const on = () => [...h.agent.cards.values()].filter((c) => c.spec?.elements.body?.props.playing).map((c) => c.cardId);
    expect([...h.agent.cards.values()].sort((a, b) => a.order - b.order).map((c) => c.cardId).slice(0, 2)).toEqual(["video", "video-pickedvideo"]);
    await h.agent.action("video", "play", { videoId: "newestvideo", at: 0 });
    await h.youtube.ask("what about battery?");
    await h.agent.action("video-pickedvideo", "play", { videoId: "pickedvideo", at: 0 });
    expect(on()).toEqual(["video-pickedvideo"]);
    // The answer was about the first one, so its times go back there.
    await h.agent.action("video-answer", "seek", { seconds: 5 });
    expect(on()).toEqual(["video"]);
    expect(h.player.at(-1)).toMatchObject({ tool: "play", args: { videoId: "newestvideo", at: 5 } });
    await h.agent.action("video-pickedvideo", "play", { videoId: "pickedvideo", at: 0 });
    await h.agent.command("1", "play the new video");
    expect(on()).toEqual(["video"]);
    await h.agent.command("2", "play the XQC video");
    expect(on()).toEqual(["video-pickedvideo"]);
    await h.agent.command("3", "play the opera video");
    expect(JSON.stringify([...h.agent.cards.values()])).toContain("None of the videos here match “opera”");
    await h.agent.action("video", "close", {});
    expect(on()).toEqual([]);
  });
  it("keeps the playing video first and its answer right after", async () => {
    const h = harness();
    await h.agent.command("1", "did my headphones arrive?");
    await h.youtube.play("play", {});
    await h.youtube.ask("what about battery?");
    expect([...h.agent.cards.values()].sort((a, b) => a.order - b.order).map((c) => c.cardId)).toEqual(["video", "video-answer", "package-headphones"]);
  });
  it("stays closed if it's closed while being found", async () => {
    const h = harness();
    const playing = h.youtube.play("play", {});
    await h.agent.dismiss("video");
    await playing;
    expect(h.agent.cards.has("video")).toBe(false);
  });
  it("is only an offer in a second window, and keeps playing in the first", async () => {
    const h = harness();
    await h.youtube.play("play", {});
    const s = h.agent.snapshot(false);
    expect(s.type === "snapshot" && s.cards.find((c) => c.cardId === "video")?.spec?.elements.body?.props.playing).toBe(false);
    expect(h.agent.cards.get("video")!.spec!.elements.body!.props.playing).toBe(true);
  });
  it("goes back to the poster when the dashboard is reopened", async () => {
    const h = harness();
    await h.youtube.play("play", {});
    const s = h.agent.snapshot(true);
    expect(s.type === "snapshot" && s.cards.find((c) => c.cardId === "video")?.spec?.elements.body?.props.playing).toBe(false);
    expect(h.card("video")!.card!.props.title).toBe("Phone review");
  });
});

describe("the inbox", () => {
  const lines = (h: ReturnType<typeof harness>) => [...h.agent.inbox.values()].map((i) => [i.cardId, i.text, i.done]);
  it("sums up the day, one line for each card", async () => {
    const h = harness();
    await h.agent.warm();
    expect(lines(h).sort()).toEqual([
      ["package-headphones", "Your headphones were delivered", false],
      ["paper", "Time to read a paper", false],
      ["video", "Marques posted a new video", false],
      ["x", "It's time for your daily scroll of 𝕏", false],
    ]);
    expect(lines(h).every(([id]) => h.agent.cards.has(id as string))).toBe(true);
    expect(h.card("x")?.body).toMatchObject({ type: "Buttons", props: { buttons: [{ action: "open", params: { url: "https://x.com/home" } }] } });
    expect(h.card("paper")?.body).toMatchObject({ type: "Papers", props: { papers: SAMPLE_PAPERS.map((p) => ({ ...p, started: false })) } });
    for (const m of h.sent) ToShell.parse(m);
  });
  it("remembers what was seen, even when the same news comes in again", async () => {
    const h = harness();
    await h.agent.command("1", "did my headphones arrive?");
    await h.agent.handle({ type: "seen", cardId: "package-headphones" });
    await h.agent.command("2", "did my headphones arrive?");
    expect(lines(h)).toEqual([["package-headphones", "Your headphones were delivered", true]]);
    const again = new Agent(h.deps); await again.load();
    expect(again.inbox.get("package-headphones")!.done).toBe(true);
  });
  it("follows a class from open to booked, and loses the line with the card", async () => {
    const h = harness(), id = `class-${WATCHED_CLASS}`;
    h.browser.spot();
    await h.pilates.watch(WATCHED_CLASS);
    h.pass(1000); await h.agent.alarm();
    expect(lines(h)).toEqual([[id, "A spot opened Thursday 7:00 pm", false]]);
    await h.agent.action(id, "book", { classId: WATCHED_CLASS });
    await h.agent.approve(h.sent.find((m) => m.type === "proposal")!.proposal.proposalId);
    // Resolved: the line and the card are gone, and what someone might need later is kept.
    expect(lines(h)).toEqual([]);
    expect(h.agent.cards.has(id)).toBe(false);
    expect(h.agent.finished).toEqual([{ cardId: id, source: "Alder Pilates", colour: "rose", text: "You're booked for reformer pilates", detail: expect.stringMatching(/^Thursday 7:00 pm, \$32, confirmation AP-\d+$/), at: expect.any(Number) }]);
    expect(h.sent.findLast((m) => m.type === "card.upsert")!.card.spec!.elements.card!.props.title).toBe("You're booked for Thursday 7:00 pm");
    expect(ToShell.parse(h.agent.snapshot(true))).toMatchObject({ finished: [{ cardId: id }] });
    const again = new Agent(h.deps); await again.load();
    expect([again.finished.length, again.cards.has(id), again.inbox.size]).toEqual([1, false, 0]);
  });
  it("finishes what's closed, and brings the daily scroll back the next day", async () => {
    const h = harness();
    await h.agent.warm();
    await h.agent.dismiss("package-headphones");
    await h.agent.handle({ type: "seen", cardId: "x" });
    expect(h.agent.finished.map((f) => f.cardId)).toEqual(["x", "package-headphones"]);
    expect([h.agent.cards.has("x"), h.agent.inbox.has("x")]).toEqual([false, false]);
    h.pass(60_000); await h.agent.opened();
    expect(h.agent.cards.has("x")).toBe(false);
    h.pass(13 * 3_600_000); await h.agent.opened();
    expect(h.agent.inbox.get("x")).toMatchObject({ done: false });
    // A card that never had a line leaves without a trace.
    await h.agent.command("1", "sing me a song"); await h.agent.dismiss("answer-1");
    expect(h.agent.finished).toHaveLength(2);
    for (const m of h.sent) ToShell.parse(m);
  });
});

describe("arrivals", () => {
  const day = 1000 * 100;
  const quiet = () => ({ systemOne: { ask: async () => { throw new Error("asked a model"); } } });
  it("says nothing about what was already there, then puts a new video in the inbox once", async () => {
    let asked = 0;
    const h = harness({ systemOne: { ask: async () => { asked++; throw new Error("asked a model"); } } });
    h.youtube.memory.video = null;
    await h.agent.warm();
    expect([...h.agent.inbox.values()].every((i) => i.newAt === null)).toBe(true);
    h.pass(day); await h.agent.alarm();
    expect(h.agent.inbox.get("video")!.newAt).toBeNull();
    h.browser.s.videos.unshift({ videoId: "brandnewone", title: "Brand new" });
    h.pass(day); await h.agent.alarm();
    const i = h.agent.inbox.get("video")!;
    expect(i).toMatchObject({ detail: "Brand new", done: false, newAt: expect.any(Number) });
    expect(h.card("video")?.body?.props.videoId).toBe("brandnewone");
    await h.agent.seen("video");
    // Taking the new one down brings the old one back, which isn't news.
    h.browser.s.videos.shift();
    h.pass(day); await h.agent.alarm();
    expect(h.agent.inbox.get("video")).toMatchObject({ detail: "Brand new", done: true, newAt: null });
    expect(asked).toBe(0);
    for (const m of h.sent) ToShell.parse(m);
  });
  it("follows a package until it's delivered", async () => {
    const h = harness(quiet()), arrived = h.browser.s.parcel, last = arrived.events[0]!;
    h.browser.s.parcel = { ...arrived, status: "On the way", events: [{ ...last, label: "Left the depot", time: "earlier" }] };
    await h.agent.warm();
    expect(h.agent.inbox.get("package-headphones")).toBeUndefined();
    expect(h.agent.cards.has("package-headphones")).toBe(false);
    h.browser.s.parcel = arrived;
    h.pass(day); await h.agent.alarm();
    expect(h.agent.inbox.get("package-headphones")).toMatchObject({ text: "Your headphones were delivered", newAt: expect.any(Number) });
    expect([...h.agent.watches.keys()]).not.toContain("package-headphones");
    expect(JSON.stringify([h.sent, [...h.db]])).not.toContain("SECRET");
  });
});

describe("the test panel", () => {
  it("sets off each notification the real way, as often as you like", async () => {
    const h = harness({ systemOne: { ask: async () => { throw new Error("asked a model"); } } }), id = `class-${WATCHED_CLASS}`;
    h.youtube.memory.video = null;
    await h.agent.warm();
    const go = async (id: string) => { h.pass(10); await h.agent.handle({ type: "simulate", id }); };
    for (const [event, cardId] of [["youtube.video", "video"], ["parcel.delivered", "package-headphones"], ["tables.table", "table-fri-1930-lume"], ["pilates.spot", id], ["pilates.spot", id]] as const) {
      await go(event);
      expect(h.agent.inbox.get(cardId)).toMatchObject({ newAt: h.deps.now(), choice: null });
    }
    await go("pilates.choice");
    expect(h.agent.inbox.get(id)!.choice!.keep).toBe("Keep Friday");
    await h.agent.action(id, "book", { classId: WATCHED_CLASS });
    await go("pilates.taken");
    expect([h.agent.inbox.has(id), h.agent.cards.has(id), h.agent.proposals.size]).toEqual([false, false, 0]);
    expect(h.sent.findLast((m) => m.type === "notice")!.text).toContain("Someone else took the Thursday 7:00 pm spot");
    for (const m of h.sent) ToShell.parse(m);
  });
});

describe("papers from Notion", () => {
  const page = { title: "Reading", url: "https://www.notion.so/r" };
  const list = (): Paper[] => [{ id: "a", title: "Secret paper", url: "https://arxiv.org/abs/1", started: true }, { id: "b", title: "Another", url: "https://b.c/x.pdf", started: false }];
  const connected = (reading: Partial<ReadingList>, over = {}) => { const h = harness({ reading: { list: async () => list(), save: async () => ({ under: "T", added: "points" }), ...reading }, ...over }); h.deps.setup.notion = { on: true, workspace: null, page, papers: 0 }; return h; };
  const papers = (h: ReturnType<typeof harness>) => h.card("paper")?.body?.props.papers as Paper[] | undefined;

  it("lists the page, picks up changes, and leaves a card that was put away alone", async () => {
    let now = list(), reads = 0;
    const h = connected({ list: async () => { reads++; return now; } });
    await h.agent.warm();
    expect(papers(h)).toMatchObject([{ title: "Secret paper", source: "arxiv.org", started: true }, { source: "b.c" }]);
    expect(h.deps.setup.notion.papers).toBe(2);
    await h.papers.refresh();
    expect(reads).toBe(1);
    const cards = () => h.sent.filter((m) => m.type === "card.upsert" && m.card.cardId === "paper").length, before = cards();
    h.pass(6 * 60_000); await h.papers.refresh();
    expect([reads, cards()]).toEqual([2, before]);
    now = now.slice(1);
    h.pass(6 * 60_000); await h.papers.refresh();
    expect(papers(h)).toHaveLength(1);
    await h.agent.dismiss("paper");
    h.pass(6 * 60_000); await h.papers.refresh();
    expect(h.agent.cards.has("paper")).toBe(false);
    for (const m of h.sent) ToShell.parse(m);
  });
  it("keeps the list it has when Notion can't be read, and says why", async () => {
    let fail = false;
    const h = connected({ list: async () => { if (fail) throw new Error("Notion needs you to connect again"); return list(); } });
    await h.agent.warm();
    fail = true; await h.papers.refresh(true);
    expect(papers(h)).toHaveLength(2);
    expect(h.deps.setup.problem).toEqual({ source: "notion", text: "Notion needs you to connect again" });
    fail = false; await h.papers.refresh(true);
    expect(h.deps.setup.problem).toBeNull();
  });
  it("goes back to samples when Notion is disconnected", async () => {
    const h = connected({});
    await h.agent.warm();
    h.agent.configure({ reading: null }); await h.papers.refresh(true);
    expect(papers(h)!.map((p) => p.title)).toEqual(SAMPLE_PAPERS.map((p) => p.title));
  });
  it("never shows a model what's on the page", async () => {
    const seen: string[] = [], reply = { text: '{"titles":{},"answer":{"title":"Hi","text":"Hello"}}', toolCalls: [], message: { role: "assistant" as const, content: "" } };
    const h = connected({}, { chat: { chat: async (i: unknown) => { seen.push(JSON.stringify(i)); return reply; } }, systemOne: { ask: async (i: unknown) => { seen.push(JSON.stringify(i)); throw new Error("off"); } } });
    await h.agent.warm();
    // Filling the page costs nothing.
    expect(seen).toEqual([]);
    await h.agent.command("1", "what is the meaning of my reading list");
    await h.agent.handle({ type: "notes.save", paperId: "a", title: "Secret paper", url: "https://arxiv.org/abs/1", points: [{ id: "n", text: "private note" }] });
    await h.agent.command("2", "tell me something else entirely");
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.join()).not.toMatch(/Secret paper|private note|arxiv\.org/);
  });
  it("only looks up papers that are on the card", async () => {
    const asked: string[] = [];
    const h = connected({}, { frame: async (url: string) => { asked.push(url); return url; } });
    await h.agent.warm();
    await h.agent.handle({ type: "paper.look", paperId: "a" });
    await h.agent.handle({ type: "paper.look", paperId: "http://localhost:8790/" });
    expect(asked).toEqual(["https://arxiv.org/abs/1"]);
    expect(h.sent.filter((m) => m.type === "paper.look").map((m) => m.read)).toEqual(["https://arxiv.org/abs/1", null]);
  });
});

describe("saving notes to Notion", () => {
  const save = { type: "notes.save" as const, paperId: "p", title: "T", url: "https://arxiv.org/pdf/1", points: [{ id: "a", text: "one" }, { id: "b", text: "two" }] };
  const said = (h: ReturnType<typeof harness>) => h.sent.filter((m) => m.type === "notes.saved");
  const saving = (f: ReadingList["save"]) => harness({ reading: { list: async () => [], save: f } });
  it("saves only what Notion doesn't have", async () => {
    const calls: Entry[] = [];
    const h = saving(async (e) => { calls.push(e); return { under: "DSpark", added: "points" }; });
    await h.agent.handle(save);
    await h.agent.handle({ ...save, points: [...save.points, { id: "c", text: "three" }] });
    await h.agent.handle(save);
    expect(calls).toEqual([{ title: "T", url: save.url, points: ["one", "two"] }, { title: "T", url: save.url, points: ["three"] }]);
    expect(said(h).map((m) => m.pointIds)).toEqual([["a", "b"], ["a", "b", "c"], ["a", "b"]]);
    for (const m of h.sent) ToShell.parse(m);
  });
  it("keeps every note when it fails, and stores none of their words", async () => {
    const h = saving(async () => { throw new Error("Notion is busy."); });
    await h.agent.handle(save);
    expect(said(h)).toEqual([{ type: "notes.saved", paperId: "p", pointIds: [], said: "Notion is busy" }]);
    expect(JSON.stringify([...h.db])).not.toContain("two");
  });
  it("runs one save at a time for a paper", async () => {
    let n = 0;
    const h = saving(async () => { n++; await new Promise((r) => setTimeout(r, 5)); return { under: "T", added: "entry" }; });
    await Promise.all([h.agent.handle(save), h.agent.handle(save)]);
    expect(n).toBe(1);
  });
});

describe("following a channel", () => {
  it("reads the new one, and keeps the old one if it can't", async () => {
    const h = harness();
    await h.agent.warm();
    expect(await h.youtube.follow("@someone")).toBe(true);
    expect(h.deps.video.channel).toBe("@someone");
    expect(h.card("video")!.body!.props.videoId).toBe("newestvideo");
    h.browser.s.fail = "The page didn't load";
    expect(await h.youtube.follow("@gone")).toBe(false);
    expect(h.deps.video.channel).toBe("@someone");
    expect(h.deps.setup.problem).toEqual({ source: "youtube", text: "Couldn't read that channel. The page didn't load" });
  });
  it("understands links, names and ids", () => {
    const id = "UCBJycsmduvYEL83R_U4JriQ";
    expect([`https://www.youtube.com/channel/${id}/videos`, id, "https://youtube.com/@mkbhd?si=x", "@mkbhd", "mkbhd", "https://evil.com/@mkbhd", "@a/../../x"].map(channelFrom)).toEqual([`channel/${id}`, `channel/${id}`, "@mkbhd", "@mkbhd", null, null, null]);
  });
});

describe("full-window views", () => {
  it("opens on request, getting the card first if it isn't there", async () => {
    const h = harness();
    await h.agent.command("1", "time to scroll twitter");
    expect(h.agent.cards.has("x")).toBe(true);
    expect([...h.agent.cards.keys()]).toEqual(["x"]);
    // Only a press can open a window, so X stops at its button.
    expect(h.sent.filter((m) => m.type === "open")).toEqual([]);
    await h.agent.command("2", "let me read a paper");
    expect(h.sent.filter((m) => m.type === "open").at(-1)).toEqual({ type: "open", cardId: "paper" });
  });
  it("closing a video leaves the offer, at once", async () => {
    const h = harness();
    await h.youtube.play("play", {});
    await h.agent.action("video", "close", {});
    expect(h.card("video")).toMatchObject({ card: { props: { title: "Phone review" } }, body: { props: { playing: false } } });
  });
  it("a video closed while it's being found doesn't start", async () => {
    const h = harness();
    await h.youtube.play("play", {});
    const again = h.youtube.play("play", {});
    await h.agent.action("video", "close", {});
    await again;
    expect(h.card("video")!.body!.props.playing).toBe(false);
    expect(h.player).toHaveLength(1);
  });
});

it("handles two requests in one sentence", async () => {
  const chat = script(reply("", [["track_package", { package: "headphones" }], ["list_classes", { day: "Thursday" }]]), reply('{"titles":{"track_package":"Arrived","list_classes":"Three on Thursday"}}'));
  const h = harness({ chat });
  await h.agent.command("1", "did my package come, and what's on thursday?");
  expect(h.card("package-headphones")).toBeTruthy();
  expect(h.card("classes-thursday")?.card?.props.title).toBe("Three on Thursday");
});
it("ignores tools the model invents", async () => {
  const chat = script(reply("", [["delete_everything", {}]]), reply('{"titles":{},"answer":{"title":"Can\'t do that","text":"No."}}'));
  const plan = await planWithModel(chat, "x", "", [], async () => { throw new Error("must not run"); }, { tools: [], rules: [], can: "" });
  expect(plan.answer?.title).toBe("Can't do that");
});
it("restores its cards after a restart", async () => {
  const h = harness();
  await h.agent.command("1", "did my headphones arrive?");
  const again = new Agent(h.deps);
  await again.load();
  expect(again.cards.has("package-headphones")).toBe(true);
  expect([...again.tasks.values()][0]?.pages[0]?.open).toBe(false);
});
it.each([
  ["did my headphones arrive?", "track_package"], ["play the new video and skip to the review", "play_video"], ["what did he say about battery?", "ask_video"],
  ["pause", "control_player"], ["what's on thursday at pilates", "list_classes"], ["book the 7pm class", "book_class"],
])("rule planner: %s", (t, name) => expect(planByRules(t, harness().agent.sources.flatMap((s) => s.tools ?? []))?.name).toBe(name));
it("drops timestamps past the end of the video", () => {
  expect(parseTimestamps("Two days [8:42], he says (1:02:03) ok", 600)).toEqual([{ text: "Two days" }, { seconds: 522 }, { text: ", he says" }, { text: " ok" }]);
});

describe("arrivals that could change a plan", () => {
  const id = `class-${WATCHED_CLASS}`;
  const opened = async (before: (h: ReturnType<typeof harness>) => Promise<unknown>) => {
    const h = harness();
    await h.pilates.watch(WATCHED_CLASS);
    await before(h);
    h.browser.spot(); h.pass(1000); await h.agent.alarm();
    return h;
  };
  const line = (h: ReturnType<typeof harness>) => h.agent.inbox.get(id);
  const bar = (h: ReturnType<typeof harness>) => [...h.agent.proposals.values()].map((p) => p.fields[1]!.value);
  const friday = (h: ReturnType<typeof harness>) => h.agent.command("f", "what pilates classes are on friday").then(() => h.agent.action("classes-friday", "book", { classId: "fri-0730-reformer" }));

  it("just says what happened when there's no plan", async () => {
    const h = await opened(async () => {});
    expect(line(h)).toMatchObject({ cardId: id, newAt: expect.any(Number), done: false, source: "Alder Pilates", text: "A spot opened Thursday 7:00 pm", detail: "Reformer pilates with Priya, $32, 1 left", choice: null });
  });
  it("offers to switch from the day they asked about, and books only once approved", async () => {
    const h = await opened((x) => x.agent.command("1", "what pilates classes are on friday"));
    expect(line(h)!.choice).toEqual({ question: "Take this instead of Friday 7:30 am?", keep: "Keep Friday", change: "Switch to Thursday" });
    await h.agent.handle({ type: "inbox.answer", cardId: id, change: true });
    expect(bar(h)).toEqual(["Thursday 7:00 pm"]);
    expect(h.browser.s.calls).not.toContain("book_class");
    await h.agent.approve([...h.agent.proposals.keys()][0]!);
    expect(h.agent.finished[0]).toMatchObject({ cardId: id, text: "You're booked for reformer pilates" });
    expect(h.agent.memory.plan).toBeNull();
    for (const m of h.sent) ToShell.parse(m);
  });
  it("swaps the booking waiting for approval, or keeps it, by voice too", async () => {
    const yes = await opened(friday);
    expect(bar(yes)).toEqual(["Friday 7:30 am"]);
    await yes.agent.command("2", "Yes, switch to Thursday");
    expect(bar(yes)).toEqual(["Thursday 7:00 pm"]);
    expect(yes.agent.cards.has("ask-2")).toBe(false);
    const no = await opened(friday);
    await no.agent.command("2", "no, keep Friday");
    expect(bar(no)).toEqual(["Friday 7:30 am"]);
    expect(line(no)).toMatchObject({ choice: null, done: true, newAt: null });
  });
  it("brings the first booking back if the new spot is gone", async () => {
    const h = await opened(friday);
    h.browser.s.fail = "Alder Pilates didn't load";
    await h.agent.answer(id, true);
    expect(bar(h)).toEqual(["Friday 7:30 am"]);
    expect(h.sent.at(-1)).toMatchObject({ type: "notice", text: "Alder Pilates didn't load." });
  });
  it("stops asking once the plan is booked, dropped or changed", async () => {
    const booked = await opened(friday);
    await booked.agent.approve([...booked.agent.proposals.keys()][0]!);
    expect(line(booked)!.choice).toBeNull();
    const dropped = await opened(friday);
    await dropped.agent.cancel([...dropped.agent.proposals.keys()][0]!);
    expect(line(dropped)).toMatchObject({ choice: null, done: false });
    const other = await opened(friday);
    await other.agent.action(id, "book", { classId: "thu-2015-mat" });
    expect(line(other)!.choice).toBeNull();
    expect(bar(other)).toEqual(["Thursday 8:15 pm"]);
  });
  it("keeps the question for a shell that opens later", async () => {
    const h = await opened(friday), s = h.agent.snapshot(true);
    expect(ToShell.parse(s)).toMatchObject({ inbox: [{ cardId: id, choice: { keep: "Keep Friday" } }] });
expect(JSON.stringify(s)).not.toMatch(/itemId|owner/);
    const again = new Agent(h.deps); await again.load();
    await again.answer(id, true);
    expect([...again.proposals.values()].map((p) => p.fields[1]!.value)).toEqual(["Thursday 7:00 pm"]);
  });
  it("keeps asking after a look, and stops once someone else takes the spot", async () => {
    const h = await opened(friday);
    await h.agent.seen(id);
    expect(line(h)).toMatchObject({ done: false, newAt: null, choice: { keep: "Keep Friday" } });
    h.browser.fill(); h.pass(2000); await h.agent.alarm();
    // Nothing to do about a full class, so nothing about it is left.
    expect([line(h), h.agent.cards.has(id)]).toEqual([undefined, false]);
    expect(bar(h)).toEqual(["Friday 7:30 am"]);
    h.browser.spot(); h.pass(2000); await h.agent.alarm();
    expect(line(h)).toMatchObject({ text: "A spot opened Thursday 7:00 pm", done: false, choice: { keep: "Keep Friday" } });
  });
  it("only takes a short yes or no as an answer", () => {
    expect(["Yes", "yeah, switch to Thursday", "ok do it"].map(yesOrNo)).toEqual([true, true, true]);
    expect(["no", "Keep Friday"].map(yesOrNo)).toEqual([false, false]);
    expect(["what about Saturday", "ok show me my package", "play the xQc video", "no, find a mat class", "Yes?"].map(yesOrNo)).toEqual([null, null, null, null, null]);
  });
});

describe("sources", () => {
  it("books a table with nothing but its own file", async () => {
    const h = harness();
    await h.agent.command("1", "find a table for 2 on friday");
    expect(h.agent.cards.get("tables-friday")).toMatchObject({ colour: "lilac" });
    expect(h.card("tables-friday")!.card!.props).toMatchObject({ label: "Tableside · Tables", title: "Friday tables" });
    expect((h.card("tables-friday")!.body!.props.rows as { main: string; note: string }[]).map((r) => [r.main, r.note])).toEqual([["Saffron Yard", "Table for 2"], ["Osteria Lume", "Taken"], ["Kiku Counter", "Table for 4"]]);
    await h.agent.command("2", "book the friday 6:00 table");
    expect(h.browser.s.calls).not.toContain("book_table");
    const [p] = [...h.agent.proposals.values()];
    expect(p).toMatchObject({ question: "Book this table?", fields: [{ value: "Saffron Yard" }, { value: "Friday 6:00 pm" }, { value: "For 2" }] });
    await h.agent.approve(p!.proposalId);
    expect(h.agent.finished[0]).toMatchObject({ source: "Tableside", colour: "lilac", text: "You have a table at Saffron Yard", detail: expect.stringMatching(/^Friday 6:00 pm, confirmation TS-\d+$/) });
    for (const m of h.sent) ToShell.parse(m);
  });
  it("needs nothing else from the agent, even for a source it has never seen", async () => {
    const h = harness(), done: unknown[] = [];
    const agent = new Agent(h.deps, [(x) => ({
      id: "mail", name: "Mail", colour: "gray", can: "read your mail",
      tools: [{ name: "read_mail", description: "", parameters: {}, rule: (t) => (/mail/.test(t) ? {} : null), run: async (_, ask) => ({ data: {}, show: () => x.show("mail-1", { title: "Dinner moved", blocks: [{ type: "Prose", parts: [{ text: "Eight?" }] }, { type: "Field", label: "Reply", button: "Send", action: "reply", params: { id: 1 } }] }, { request: ask.text }) }) }],
      actions: { reply: (p, cardId) => done.push([p, cardId]) },
    })]);
    await agent.command("1", "any mail?");
    expect(Object.keys(agent.cards.get("mail-1")!.spec!.elements)).toEqual(["card", "body", "body-1"]);
    await agent.action("mail-1", "reply", { id: 1, text: "Yes" });
    // Only its own actions, on its own cards.
    await agent.action("mail-1", "constructor", {}); await agent.action("nope", "reply", {});
    expect(done).toEqual([[{ id: 1, text: "Yes" }, "mail-1"]]);
    await agent.command("2", "do a dance");
    expect(JSON.stringify(agent.cards.get("answer-2"))).toContain("I can read your mail.");
  });
  it("never offers one source's news instead of another's plan", async () => {
    const h = harness();
    await h.agent.command("1", "what pilates classes are on friday");
    await h.agent.handle({ type: "simulate", id: "tables.table" });
    expect(h.agent.inbox.get("table-fri-1930-lume")).toMatchObject({ text: "A table opened Friday 7:30 pm", choice: null });
  });
  it("keeps what's finished from before, and builds the rest again", async () => {
    const h = harness();
    h.db.set("memory", { warmed: true, history: [] }); h.db.set("cards", [{ cardId: "x", size: "M", spec: { root: "card", elements: {} } }]);
    h.db.set("finished", [{ cardId: "c", source: "Alder Pilates", text: "Booked", detail: "", at: 1 }]);
    await h.agent.load();
    expect([h.agent.cards.size, h.agent.memory.warmed, h.agent.finished[0]!.colour]).toEqual([0, false, "rose"]);
  });
});
