import { z } from "zod";

// ---------- ToolHost: one interface, wherever a page lives ----------
export interface ToolInfo {
  name: string;
  description: string;
  inputSchema?: unknown;
  annotations?: { readOnly?: boolean; consequential?: boolean };
}
export type ToolResult = { ok: true; result: unknown } | { ok: false; error: string };

export interface ToolHost {
  openPage(i: { taskId: string; url: string }): Promise<{ pageId: string; title: string }>;
  listTools(i: { pageId: string }): Promise<ToolInfo[]>;
  callTool(i: { pageId: string; tool: string; args: unknown }): Promise<ToolResult>;
  closeTask(i: { taskId: string }): Promise<void>;
}
export interface BrowserHost extends ToolHost {
  /** A data: URL of the page as it looks now, or null if it can't be captured. */
  thumbnail(i: { pageId: string }): Promise<string | null>;
}

// ---------- Session socket ----------
export const Spec = z.object({
  root: z.string(),
  elements: z.record(
    z.string(),
    z.object({
      type: z.string(),
      props: z.record(z.string(), z.unknown()),
      children: z.array(z.string()).optional(),
      on: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
});
export type Spec = z.infer<typeof Spec>;

/** What a source can wear. Each one is a set of tokens in packages/ui. Gray is for what has no source. */
export const Colour = z.enum(["coral", "amber", "rose", "sky", "sage", "lilac", "gray"]);
export type Colour = z.infer<typeof Colour>;

export const CardState = z.object({
  cardId: z.string(),
  colour: Colour,
  spec: Spec.nullable(),
  /** Set while a plan runs: the card shows a skeleton, or its old content with a live dot. */
  pending: z.string().nullable(),
  order: z.number(),
});
export type CardState = z.infer<typeof CardState>;

export const Step = z.object({
  taskId: z.string(),
  pageId: z.string().nullable(),
  label: z.string(),
  tool: z.string().optional(),
  args: z.string().optional(),
  failed: z.boolean().optional(),
});
export type Step = z.infer<typeof Step>;

export const PageState = z.object({
  pageId: z.string(),
  url: z.string(),
  title: z.string(),
  frame: z.string().nullable(),
  open: z.boolean(),
});
export type PageState = z.infer<typeof PageState>;

export const TaskState = z.object({
  taskId: z.string(),
  request: z.string(),
  colour: Colour,
  status: z.enum(["running", "done", "failed"]),
  /** Background tasks (watchers, warm-up) never open the drawer by themselves. */
  background: z.boolean(),
  startedAt: z.number(),
  steps: z.array(Step),
  pages: z.array(PageState),
});
export type TaskState = z.infer<typeof TaskState>;

export const Proposal = z.object({
  proposalId: z.string(),
  cardId: z.string(),
  question: z.string(),
  fields: z.array(z.object({ label: z.string(), value: z.string() })),
});
export type Proposal = z.infer<typeof Proposal>;

/** One line of the inbox. It leads to the card with the same id. */
export const InboxItem = z.object({
  cardId: z.string(),
  /** Where it came from, such as "YouTube". */
  source: z.string(),
  colour: Colour,
  text: z.string(),
  detail: z.string(),
  /** Seen, watched, read or booked. */
  done: z.boolean(),
  /** When it arrived by itself, until it's been looked at. Null for lines that were there from the start. */
  newAt: z.number().nullable(),
  /** Set when it could replace what the person was about to do. It stays until they choose. */
  choice: z.object({ question: z.string(), keep: z.string(), change: z.string() }).nullable(),
});
export type InboxItem = z.infer<typeof InboxItem>;

/** A line that's over: what it said, and when it was finished. Its card is gone. */
export const Finished = InboxItem.pick({ cardId: true, source: true, colour: true, text: true, detail: true }).extend({ at: z.number() });
export type Finished = z.infer<typeof Finished>;

/** What can be set up on the connections page. */
export const Connection = z.enum(["notion", "openrouter", "youtube"]);
export type Connection = z.infer<typeof Connection>;

export const PageChoice = z.object({ id: z.string(), title: z.string(), url: z.string() });
export type PageChoice = z.infer<typeof PageChoice>;

export const Setup = z.object({
  /** Where the key came from: signing in, or .dev.vars. */
  openrouter: z.enum(["signed in", "file"]).nullable(),
  tracking: z.boolean(),
  carrier: z.string(),
  model: z.string(),
  /** Whether someone signed in, and the page their reading list is on once they've picked it. */
  notion: z.object({ on: z.boolean(), workspace: z.string().nullable(), page: z.object({ title: z.string(), url: z.string() }).nullable(), papers: z.number() }),
  /** The followed channel's name, or what was typed until it's been read. */
  channel: z.string(),
  /** The last thing that went wrong with a connection. */
  problem: z.object({ source: Connection, text: z.string() }).nullable(),
});
export type Setup = z.infer<typeof Setup>;

/** Something the test panel can set off. Each source brings its own. */
export const Trial = z.object({ id: z.string(), label: z.string() });
export type Trial = z.infer<typeof Trial>;

export const ToAgent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("command"), id: z.string(), text: z.string().min(1).max(2000), source: z.enum(["typed", "voice"]) }),
  z.object({ type: z.literal("approve"), proposalId: z.string() }),
  z.object({ type: z.literal("cancel"), proposalId: z.string() }),
  z.object({ type: z.literal("action"), cardId: z.string(), action: z.string(), params: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("dismiss"), cardId: z.string() }),
  /** Whether to change to what a line of the inbox offers. This books nothing: a change still has to be approved. */
  z.object({ type: z.literal("inbox.answer"), cardId: z.string(), change: z.boolean() }),
  z.object({ type: z.literal("seen"), cardId: z.string() }),
  /** The person pressed Save to Notion. */
  z.object({ type: z.literal("notes.save"), paperId: z.string(), title: z.string().min(1).max(500), url: z.url({ protocol: /^https?$/ }), points: z.array(z.object({ id: z.string(), text: z.string().min(1).max(20_000) })).min(1).max(90) }),
  /** Whether this paper can be shown beside its notes. */
  z.object({ type: z.literal("paper.look"), paperId: z.string() }),
  z.object({ type: z.literal("simulate"), id: z.string() }),
  // Settings. Only the connections page sends these.
  z.object({ type: z.literal("notion.pages"), query: z.string().min(1).max(300) }),
  z.object({ type: z.literal("notion.page"), page: PageChoice }),
  z.object({ type: z.literal("notion.refresh") }),
  z.object({ type: z.literal("disconnect"), source: z.enum(["notion", "openrouter"]) }),
  z.object({ type: z.literal("channel"), text: z.string().min(1).max(300) }),
  z.object({
    type: z.literal("tool.result"),
    callId: z.string(),
    result: z.union([
      z.object({ ok: z.literal(true), result: z.unknown() }),
      z.object({ ok: z.literal(false), error: z.string() }),
    ]),
  }),
]);
export type ToAgent = z.infer<typeof ToAgent>;

export const ToShell = z.discriminatedUnion("type", [
  z.object({ type: z.literal("snapshot"), cards: z.array(CardState), tasks: z.array(TaskState), proposals: z.array(Proposal), inbox: z.array(InboxItem), finished: z.array(Finished), setup: Setup, trials: z.array(Trial) }),
  z.object({ type: z.literal("setup"), setup: Setup }),
  /** Pages that match what was typed, to pick a reading list from. */
  z.object({ type: z.literal("notion.pages"), query: z.string(), pages: z.array(PageChoice), problem: z.string().nullable() }),
  /** The address to show the paper at, or null if its site won't allow that. */
  z.object({ type: z.literal("paper.look"), paperId: z.string(), read: z.string().nullable() }),
  z.object({ type: z.literal("inbox"), inbox: z.array(InboxItem) }),
  /** A line is over. The agent has already let go of it and its card; the shell crosses it out before they leave. */
  z.object({ type: z.literal("finish"), item: Finished }),
  /** Opens a card's full-window view, as if the person had pressed it. */
  z.object({ type: z.literal("open"), cardId: z.string() }),
  /** Which notes Notion now has, and what to tell the person. Empty when the save didn't work. */
  z.object({ type: z.literal("notes.saved"), paperId: z.string(), pointIds: z.array(z.string()), said: z.string() }),
  /** Quiet when it came by itself, so the page stays where it is. */
  z.object({ type: z.literal("card.upsert"), card: CardState, quiet: z.boolean().optional() }),
  z.object({ type: z.literal("card.pending"), cardId: z.string(), label: z.string(), order: z.number() }),
  z.object({ type: z.literal("card.settled"), cardId: z.string() }),
  z.object({ type: z.literal("card.remove"), cardId: z.string() }),
  z.object({ type: z.literal("task.start"), task: TaskState }),
  z.object({ type: z.literal("task.step"), step: Step }),
  z.object({ type: z.literal("task.page"), taskId: z.string(), page: PageState }),
  z.object({ type: z.literal("task.frame"), taskId: z.string(), pageId: z.string(), png: z.string() }),
  z.object({ type: z.literal("task.status"), taskId: z.string(), status: z.enum(["running", "done", "failed"]) }),
  z.object({ type: z.literal("proposal"), proposal: Proposal }),
  z.object({ type: z.literal("proposal.closed"), proposalId: z.string() }),
  z.object({ type: z.literal("tool.call"), callId: z.string(), pageId: z.string(), tool: z.string(), args: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("notice"), text: z.string() }),
]);
export type ToShell = z.infer<typeof ToShell>;
