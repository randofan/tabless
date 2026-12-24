import { describe, expect, it } from "vitest";
import { assemble, compose, fromData, plain } from "@tabless/compose";
import type { Spec } from "@tabless/contracts";
import { checkSpec } from "@tabless/catalog";
import { openRouterChat, openRouterSystemOne, type Question, type SystemOneClient } from "@tabless/openrouter";
import { look } from "@tabless/watch";
import { samples } from "../apps/shell/src/Design.tsx";
import { bookClass, freshState, OPENS_AFTER_MS, tick } from "../sites/studio/src/store.ts";
import { WATCHED_CLASS } from "@tabless/fixtures";
import { playerTools } from "../sites/player/src/tools.ts";
import { safely } from "@tabless/webmcp";
import { readChannelVideos } from "../packages/adapters/src/youtube-channel.ts";
import { fakeBrowser } from "./fakes.ts";

const jev = (over: Record<string, [string | boolean, number]> = {}): SystemOneClient => ({
  ask: async ({ questions }) => Object.fromEntries(Object.entries(questions as Record<string, Question>).map(([k, q]) => {
    const [value, confidence] = over[k] ?? [q.type === "choice" ? Object.keys(q.criteria)[0]! : true, 0.9];
    return [k, { value, confidence }];
  })) as never,
});

describe("compose", () => {
  const types = (spec: Spec) => ["body", "body-1", "body-2"].map((k) => spec.elements[k]?.type).filter(Boolean);
  const loan = samples.plain!;
  it("makes a valid card from every sample", () => { for (const s of Object.values(samples)) expect(checkSpec(assemble(s))).toEqual([]); });
  it("lays out data nobody has laid out", () => {
    const [rows, facts] = plain(loan);
    expect(rows).toEqual({ type: "Rows", rows: [{ id: "1", main: "Piranesi", detail: "Susanna Clarke", end: "Friday" }, { id: "2", main: "The Overstory", detail: "Richard Powers", end: "Friday" }] });
    expect(facts).toEqual({ type: "Facts", facts: [{ label: "Branch", value: "Main library" }, { label: "Renewals left", value: "2" }] });
    expect(fromData({ events: [{ time: "Mon", label: "Sent" }], photo: "https://a.b/c.jpg" }).map((b) => b.type)).toEqual(["Image", "Timeline"]);
    expect(fromData({ balance: 12 })).toEqual([{ type: "Stat", value: "12", caption: "Balance" }]);
    expect(() => plain({ label: "", title: "", data: {} })).toThrow("nothing in this data");
  });
  it("lets Jev put the value someone asked for on top, copied exactly", async () => {
    const spec = await compose(samples.timeline!, "where did they leave my headphones?", jev({ first: ["v1", 0.9] }));
    expect(types(spec)).toEqual(["Stat", "Timeline"]);
    expect(Object.values(samples.timeline!.data!)).toContain(spec.elements.body!.props.value);
  });
  it("lets Jev reorder and leave things out, but only when the layout isn't fixed", async () => {
    expect(types(await compose(loan, "how many renewals do I have?", jev({ first: ["b1", 0.9], keep0: [false, 0.9] })))).toEqual(["Facts"]);
    const asked: string[] = [];
    await compose(samples.message!, "what did Sam say?", { ask: async (i) => { asked.push(...Object.keys(i.questions)); throw new Error("off"); } });
    expect(asked).toEqual(["first"]);
  });
  it("keeps the plain layout when Jev isn't sure, is down, or wasn't asked", async () => {
    const usual = types(assemble(loan));
    expect(types(await compose(loan, "books?", jev({ first: ["b1", 0.41] })))).toEqual(usual);
    expect(types(await compose(loan, "books?", { ask: async () => { throw new Error("down"); } }))).toEqual(usual);
    expect(types(await compose(loan, null, { ask: async () => { throw new Error("asked a model"); } }))).toEqual(usual);
  });
  it("refuses blocks that aren't in the catalog, or don't fit it", () => {
    expect(checkSpec({ root: "a", elements: { a: { type: "constructor", props: {} } } })).toEqual(["a: unknown block constructor"]);
    expect(() => assemble({ label: "", title: "", blocks: [{ type: "Image", src: "javascript:alert(1)", alt: "" }] })).toThrow("not valid");
  });
});

describe("background looks", () => {
  it("reads one tool and closes the page, even when it fails", async () => {
    const b = fakeBrowser(), at = { url: "http://localhost/", tool: "class_status", args: { classId: WATCHED_CLASS } };
    expect(await look(b.host, "t", at)).toMatchObject({ id: WATCHED_CLASS, spotsLeft: 0 });
    await expect(look(b.host, "t", { ...at, args: { classId: "nope" } })).rejects.toThrow("No class");
    expect(b.s.open.size).toBe(0);
  });
});

describe("OpenRouter client", () => {
  const at = (body: unknown, status = 200) => { const calls: any[] = []; return { calls, fetch: (async (url: string, init: RequestInit) => { calls.push([url, JSON.parse(String(init.body))]); return Response.json(body, { status }); }) as never }; };
  it("reads System One answers as value and confidence", async () => {
    const f = at({ answers: { a: { type: "choice", choice: "x", probabilities: { x: 0.8, y: 0.2 } }, b: { type: "noul", noul: 0.1 } } });
    const r = await openRouterSystemOne({ key: "k", model: "typesafe/jev-1.13", fetch: f.fetch }).ask({ state: {}, questions: { a: { type: "choice", instructions: "", criteria: { x: "", y: "" } }, b: { type: "noul", instructions: "" } } });
    expect(r).toEqual({ a: { value: "x", confidence: 0.8 }, b: { value: false, confidence: 0.9 } });
    expect(f.calls[0][0]).toBe("https://openrouter.ai/api/v1/systemone");
  });
  it("passes on what OpenRouter says went wrong", async () => {
    const f = at({ error: { message: "No credits" } }, 402);
    await expect(openRouterChat({ key: "k", model: "m", fetch: f.fetch }).chat({ messages: [] })).rejects.toThrow("No credits");
  });
});

describe("sites", () => {
  it("opens a spot after the delay, books it once", () => {
    const s = freshState(0);
    expect(tick(s, OPENS_AFTER_MS - 1)).toBe(s);
    expect(() => bookClass(s, WATCHED_CLASS)).toThrow("full");
    const { state, result } = bookClass(tick(s, OPENS_AFTER_MS), WATCHED_CLASS);
    expect(result).toMatchObject({ booked: true, spotsLeft: 0 });
    expect(() => bookClass(state, WATCHED_CLASS)).toThrow("already");
  });
  it("player tools drive the player and return errors instead of throwing", async () => {
    const log: unknown[] = [];
    const tools = playerTools(async () => ({ loadVideoById: (o) => log.push(o), seekTo: (s) => log.push(s), playVideo() {}, pauseVideo() {}, getCurrentTime: () => 4.2, getDuration: () => 60, getPlayerState: () => 1 }));
    const run = (n: string, a: unknown) => safely(tools.find((t) => t.name === n)!.handler, a);
    expect(await run("play", { videoId: "abcdefghijk", at: 30 })).toEqual({ ok: true, result: { videoId: "abcdefghijk", at: 30 } });
    expect(await run("play", { videoId: "nope" })).toMatchObject({ ok: false });
    expect(await run("seek", { seconds: -4 })).toEqual({ ok: false, error: "Give the time in seconds" });
    expect(await run("now", {})).toMatchObject({ result: { seconds: 4, playing: true } });
    expect(log).toEqual([{ videoId: "abcdefghijk", startSeconds: 30 }]);
  });
  it("reads a channel's videos, newest first", () => {
    const lockup = (contentId: string, content: string, contentType = "LOCKUP_CONTENT_TYPE_VIDEO") => ({ lockupViewModel: { contentId, contentType, metadata: { lockupMetadataViewModel: { title: { content } } } } });
    const page = { metadata: { channelMetadataRenderer: { title: "M" } }, contents: [lockup("aaaaaaaaaaa", "Q&A"), lockup("PLlist", "A playlist", "LOCKUP_CONTENT_TYPE_PLAYLIST"), lockup("bbbbbbbbbbb", "Older")] };
    expect(readChannelVideos(page)).toEqual({ channel: "M", videos: [{ videoId: "aaaaaaaaaaa", title: "Q&A", duration: null }, { videoId: "bbbbbbbbbbb", title: "Older", duration: null }] });
    expect(readChannelVideos({ x: { lockupViewModel: { contentId: "ccccccccccc", metadata: { lockupMetadataViewModel: { title: { content: "Long" } } }, contentImage: { overlay: { thumbnailBadgeViewModel: { text: "1:02:03" } } } } } }).videos).toEqual([{ videoId: "ccccccccccc", title: "Long", duration: 3723 }]);
  });
});
