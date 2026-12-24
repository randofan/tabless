import type { BrowserHost, CardState, Colour, Connection, Finished, Setup, ToAgent, ToolResult, ToShell } from "@tabless/contracts";
import type { Widget } from "@tabless/compose";
import type { Look, Watch } from "@tabless/watch";
import type { ChatClient, SystemOneClient } from "@tabless/openrouter";
import type { ReadingList } from "./notion.ts";
import type { VideoSource } from "./video.ts";

/**
 * One place things come from, such as a studio or a carrier. This is all the agent knows about it:
 * what it can be asked, what it watches, and what needs approval. To add one, write a file in
 * sources/ and list it in sources/index.ts.
 */
export interface Source {
  id: string;
  /** What people call it, such as "YouTube". It names its cards and inbox lines. */
  readonly name: string;
  colour: Colour;
  /** What it adds to "I can …", such as "check your package". */
  can: string;
  tools?: Tool[];
  /** Anything the planner should know, one line each. */
  rules?: string[];
  /** What's true right now, for the planner. Never put anything private here: it goes to a model. */
  context?(): string;
  /** What pressing something in one of its cards does. */
  actions?: Record<string, (params: Record<string, unknown>, cardId: string) => unknown>;
  /** What it can commit to. The agent asks first, always. */
  offers?: Offers;
  /** How often to check, as a multiple of the usual pace. 1 if left out. */
  every?: number;
  /** Looks at something it watches, and returns what it looks like now. It must not ask a model. */
  check?(watch: Watch): Promise<string | null>;
  /** Fills its part of the page the first time. It must not ask a model. */
  start?(): unknown;
  /** After a restart, for anything left unfinished. */
  resume?(): unknown;
  /** Each time the page is opened. */
  opened?(): unknown;
  /** Its card was closed. */
  dismissed?(cardId: string): void;
  /** How a card looks in a window that has just opened, if that's different. */
  fresh?(card: CardState): CardState;
  /** Messages from its own full-window view. */
  on?: { [K in ToAgent["type"]]?: (m: Extract<ToAgent, { type: K }>) => unknown };
  /** Buttons for the test panel at /?dev. Each should go through the real check. */
  trials?: Record<string, { label: string; run(): unknown }>;
}

export interface Tool {
  name: string;
  description: string;
  parameters: object;
  /** Reads plain requests when no planning model is connected. */
  rule?(text: string): Record<string, unknown> | null;
  /** Keeps the request's own placeholder up until there's a card. Leave it out if the tool puts up its own. */
  holds?: boolean;
  run(args: Record<string, any>, ask: Ask): Promise<Outcome>;
}
export interface Ask {
  text: string;
  /** Lasts as long as this one request, so one tool can use what another just read. */
  memo: Record<string, unknown>;
}
export interface Outcome {
  /** What the planner gets to read. */
  data: unknown;
  /** Draws the card once the planner is done, with its headline if it wrote one. */
  show?(title?: string): Promise<void>;
  /** This settles the request, and replaces anything else its source was going to show. */
  done?: boolean;
  /** What it told the person, so the planner can follow up on it. */
  said?: string;
}

/** A card, without where it's from: the agent adds that. */
export interface Shown extends Omit<Widget, "label"> {
  /** What it's about, after the source's name: "Alder Pilates · Classes". */
  about?: string;
  /** Instead of the source's name and what it's about. */
  label?: string;
  /** Opening it is all there is to do, so that finishes it. */
  once?: boolean;
}
export interface Told { cardId: string; text: string; detail: string }

/** Something with a time of its own, that could be someone's plan. */
export interface Slot { id: string; day: string; time: string }
export interface Offer extends Slot { question: string; fields: { label: string; value: string }[] }
export interface Offers {
  /** Reads it again. Throws if it can't be had any more. */
  check(id: string): Promise<Offer>;
  /** Only runs once the person has pressed Approve. */
  commit(id: string): Promise<{ shown: Shown; told: Omit<Told, "cardId"> }>;
  /** While it runs, such as "Booking". */
  doing: string;
  /** If it doesn't work, such as "The class wasn't booked". */
  failed: string;
}

/** A task in the side tabs, with the pages it opens. */
export interface Browse {
  /** Opens a page in the hidden browser. "as" replaces the host in what's shown; "adds" says Tabless brings the tools. */
  open(url: string, o?: { as?: string; adds?: boolean }): Promise<string>;
  /** Runs one of the page's tools. "shown" is what the side tab says about the arguments: leave out anything private. */
  call<T>(page: string, tool: string, args: Record<string, unknown>, label: string, shown?: string): Promise<T>;
  step(label: string): void;
}

/** What only some sources need. A site with its own address needs none of this. */
export interface Extras {
  /** Runs a tool in the visible player page, through the shell. */
  player(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
  video: VideoSource;
  /** The reading list in Notion. Null until someone signs in and picks a page. */
  reading: ReadingList | null;
  /** The address a paper can be shown at beside its notes, or null. */
  frame(url: string): Promise<string | null>;
  carrier: { name: string; url: string; number: string };
}
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  clear(): Promise<void>;
}
export interface Deps extends Extras {
  browser: BrowserHost;
  chat: ChatClient | null;
  systemOne: SystemOneClient | null;
  store: Store;
  send(m: ToShell): void;
  /** Addresses of the sample sites, by name. */
  sites: Record<string, string>;
  /** Changes a sample site, for trying things out. */
  poke(site: string, path: string): Promise<void>;
  schedule(at: number): Promise<void>;
  setup: Setup;
  now(): number;
  frameMs: number;
  watchMs: number;
}

/** What the agent does for a source. */
export interface Host {
  readonly deps: Readonly<Deps>;
  /** Runs work that shows up as a side tab. */
  task<T>(request: string, work: (b: Browse) => Promise<T>, o?: { background?: boolean; taskId?: string }): Promise<T>;
  /** One quiet look at one page, with no side tab. For watching. */
  look<T>(at: Look): Promise<T>;

  /** Puts up or changes a card. Pass the request when someone asked: Jev may then pick what goes on top. "quiet" leaves the page where it is. */
  show(cardId: string, shown: Shown, o?: { request?: string; quiet?: boolean; place?: number }): Promise<void>;
  /** A card that only says something. */
  say(cardId: string, about: string, title: string, text: string): Promise<void>;
  failed(cardId: string, about: string, e: unknown): Promise<void>;
  /** Shows that a card is on its way. */
  pending(cardId: string, label: string, place?: number): void;
  settle(cardId: string): void;
  card(cardId: string): CardState | undefined;
  cards(): CardState[];
  put(card: CardState): Promise<void>;

  /** Adds or changes an inbox line, quietly. */
  note(told: Told): Promise<void>;
  /** Adds one that came by itself, at the top. With a slot, it can offer to change the plan. */
  arrive(told: Told, slot?: Slot): Promise<void>;
  /** Takes away a card and its line, because there's nothing left to do about it. */
  withdraw(cardId: string): Promise<void>;
  has(cardId: string): boolean;
  /** The person has looked at it. */
  seen(cardId: string): Promise<void>;
  finished(cardId: string): Finished | undefined;
  /** The card is there for something the person had in mind to do. */
  plan(slot: Slot | null, cardId?: string): Promise<void>;
  planned(id: string): boolean;

  /** Reads an offer again, then asks for approval. Nothing is sent. */
  offer(cardId: string, id: string): Promise<void>;
  /** The same, when it has just been read. */
  propose(cardId: string, offer: Offer): Promise<void>;
  /** Stops asking for approval of something that's gone. Says whether anyone was asked. */
  drop(id: string): Promise<boolean>;

  /** Keeps checking it. "wait" is how long until the first look. */
  watch(id: string, before?: string | null, wait?: number): Promise<void>;
  unwatch(id: string): Promise<void>;
  watching(): Watch[];
  /** Checks right now, as if the last look had found "before". For trials. */
  recheck(id: string, before: string | null): Promise<void>;

  /** What the source keeps between restarts. */
  memory<T extends object>(initial: T): T;
  save(): Promise<void>;
  notice(text: string): void;
  send(m: ToShell): void;
  setup(s: Partial<Setup>): void;
  /** Swaps what a source was given, such as which channel to follow. */
  use(d: Partial<Extras>): void;
  trouble(connection: Connection, text: string | null): void;
}
export type Make<S extends Source = Source> = (h: Host) => S;

export const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/[.\s]+$/, "");
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
export const hostOf = (url: string) => new URL(url).host.replace(/^www\./, "");
/** Parameters for a tool, as JSON Schema. */
export const args = (properties: object = {}, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
export const DAY = /\b(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b/i;
