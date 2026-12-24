import type { CardState, Connection, Finished, InboxItem, PageState, Proposal, Setup, Step, TaskState, ToAgent, ToShell } from "@tabless/contracts";
import { compose } from "@tabless/compose";
import { look, type Watch } from "@tabless/watch";
import type { ChatMessage } from "@tabless/openrouter";
import { planByRules, planWithModel, type Use } from "./planner.ts";
import { hostOf, reason, type Ask, type Browse, type Deps, type Host, type Make, type Offer, type Outcome, type Shown, type Slot, type Source, type Told } from "./source.ts";
import { SOURCES } from "./sources/index.ts";

export type { Deps } from "./source.ts";
/** Messages about connections. They need storage and sign-ins, so index.ts takes them. */
export type Settings = "notion.pages" | "notion.page" | "notion.refresh" | "disconnect" | "channel";

/** Which source made something, and which of its things it's about. Neither goes to the shell. */
type Owned = { owner: string; itemId?: string };
type Card = CardState & Owned & { once?: boolean };
type Line = InboxItem & Owned;
type Waiting = Proposal & Owned & { itemId: string };
interface Memory {
  history: ChatMessage[];
  /** What they last looked at booking and haven't booked or turned down. News from the same source can offer to change it. */
  plan: Slot & { owner: string; cardId: string } | null;
  warmed: boolean;
  /** What each source keeps. */
  of: Record<string, object>;
}

const FINISHED_KEPT = 200;
const id = () => crypto.randomUUID().slice(0, 8);
const bare = <T extends Owned>({ owner: _, itemId: __, ...rest }: T): Omit<T, keyof Owned> => rest;
const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words.join(""));

class Task {
  pages = new Map<string, PageState>();
  active: string | null = null;
  constructor(readonly state: TaskState) {}
}

/** Runs the sources: their tasks, cards, inbox lines, approvals and watches. It never knows which source it's dealing with. */
export class Agent {
  cards = new Map<string, Card>();
  tasks = new Map<string, TaskState>();
  proposals = new Map<string, Waiting>();
  watches = new Map<string, Watch>();
  inbox = new Map<string, Line>();
  /** What's over, newest first. */
  finished: Finished[] = [];
  memory: Memory = { history: [], plan: null, warmed: false, of: {} };
  /** In the order they're asked, and shown on a new page. */
  readonly sources: Source[];
  private made = new Map<Make, Source>();
  private warming: Promise<void> | null = null;

  constructor(private d: Deps, makes: Make[] = SOURCES) {
    this.sources = makes.map((make) => {
      let self!: Source;
      self = make(this.host(() => self));
      this.made.set(make, self);
      return self;
    });
    if (new Set(this.sources.map((s) => s.id)).size !== this.sources.length) throw new Error("Two sources have the same id");
  }
  /** One source, with whatever it has besides the usual. For index.ts, which knows about connections. */
  use<S extends Source>(make: Make<S>): S { return this.made.get(make) as S; }
  private source(sourceId: string) { return this.sources.find((s) => s.id === sourceId); }

  // ---------- state ----------
  async load() {
    const s = this.d.store;
    this.finished = ((await s.get<Finished[]>("finished")) ?? []).map((f) => ({ ...f, colour: f.colour ?? this.sources.find((x) => x.name === f.source)?.colour ?? "gray" }));
    const memory = await s.get<Partial<Memory>>("memory");
    // Saved before sources kept their own memory. What's finished stays; the rest is built again.
    if (memory && !memory.of) {
      for (const taskId of (await s.get<string[]>("tasks")) ?? []) await s.put(`task:${taskId}`, undefined);
      for (const k of ["cards", "tasks", "proposals", "watches", "inbox", "memory"]) await s.put(k, undefined);
      return;
    }
    this.cards = new Map(((await s.get<Card[]>("cards")) ?? []).map((c) => [c.cardId, { ...c, pending: null }]));
    for (const taskId of (await s.get<string[]>("tasks")) ?? []) {
      const t = await s.get<TaskState>(`task:${taskId}`);
      if (t) this.tasks.set(taskId, { ...t, status: t.status === "running" ? "failed" : t.status, pages: t.pages.map((p) => ({ ...p, open: false })) });
    }
    this.proposals = new Map(((await s.get<Waiting[]>("proposals")) ?? []).map((p) => [p.proposalId, p]));
    this.watches = new Map(((await s.get<Watch[]>("watches")) ?? []).map((w) => [key(w), w]));
    this.inbox = new Map(((await s.get<Line[]>("inbox")) ?? []).map((i) => [i.cardId, i]));
    this.memory = { ...this.memory, ...memory };
  }
  /** A connection was made, changed or dropped. */
  configure(d: Partial<Deps>) {
    Object.assign(this.d, d);
    this.d.send({ type: "setup", setup: this.d.setup });
  }
  private setup(s: Partial<Setup>) { this.configure({ setup: { ...this.d.setup, ...s } }); }
  trouble(source: Connection, text: string | null) {
    if (text) this.setup({ problem: { source, text } });
    else if (this.d.setup.problem?.source === source) this.setup({ problem: null });
  }
  private saveCards() { return this.d.store.put("cards", [...this.cards.values()].filter((c) => c.spec)); }
  private saveMemory() { return this.d.store.put("memory", this.memory); }
  private saveProposals() { return this.d.store.put("proposals", [...this.proposals.values()]); }
  private async saveWatches() {
    await this.d.store.put("watches", [...this.watches.values()]);
    const next = Math.min(...[...this.watches.values()].map((w) => w.nextAt));
    if (Number.isFinite(next)) await this.d.schedule(next);
  }

  snapshot(firstShell: boolean): ToShell {
    // A window that just opened may show less: no video plays in it yet. Another window may be watching,
    // so only the first one changes what's kept.
    const cards = [...this.cards.values()].map((c) => {
      const fresh = c.spec && this.source(c.owner)?.fresh?.(c);
      if (!fresh || fresh === c) return bare(c);
      if (firstShell) this.cards.set(c.cardId, { ...c, ...fresh });
      return bare({ ...c, ...fresh });
    });
    return { type: "snapshot", cards, tasks: [...this.tasks.values()], proposals: [...this.proposals.values()].map(bare), inbox: this.lines(), finished: this.finished, setup: this.d.setup, trials: this.sources.flatMap((s) => Object.entries(s.trials ?? {}).map(([k, t]) => ({ id: `${s.id}.${k}`, label: t.label }))) };
  }

  // ---------- inbox ----------
  /** Adds or updates one line, quietly. The same line stays done; a changed one comes back. */
  private async note(s: Source, i: Told) {
    const old = this.inbox.get(i.cardId), same = !!old && old.text === i.text && old.detail === i.detail;
    if (!same) this.inbox.set(i.cardId, { ...this.line(s, i), newAt: null });
    await this.saveInbox();
  }
  private line(s: Source, { cardId, text, detail }: Told): Line { return { cardId, text, detail, owner: s.id, source: s.name, colour: s.colour, done: false, newAt: this.d.now(), choice: null }; }
  /** A line that arrives by itself, which is all a notification is. With a plan it could replace, it asks. */
  private async arrive(s: Source, i: Told, c?: Slot) {
    const plan = c && this.memory.plan, line = this.line(s, i);
    if (c && plan && plan.owner === s.id && plan.id !== c.id) {
      const name = (x: Slot) => (plan.day === c.day ? x.time : x.day);
      line.choice = { question: `Take this instead of ${plan.day} ${plan.time}?`, keep: `Keep ${name(plan)}`, change: `Switch to ${name(c)}` };
      line.itemId = c.id;
    }
    // Written last, so it's the newest.
    this.inbox.delete(i.cardId);
    this.inbox.set(i.cardId, line);
    await this.saveInbox();
  }
  async seen(cardId: string) {
    const i = this.inbox.get(cardId);
    if (!i) return;
    if (this.cards.get(cardId)?.once) return this.finish(cardId, i);
    if (i.done && !i.newAt) return;
    // Looking at it doesn't answer it.
    this.inbox.set(cardId, { ...i, done: !i.choice, newAt: null });
    await this.saveInbox();
  }
  /** Resolved: the line moves to the finished ones, and the card goes with it. */
  private async finish(cardId: string, { source, colour, text, detail }: Pick<InboxItem, "source" | "colour" | "text" | "detail">) {
    const item: Finished = { cardId, source, colour, text, detail, at: this.d.now() };
    this.inbox.delete(cardId);
    this.cards.delete(cardId);
    this.finished = [item, ...this.finished].slice(0, FINISHED_KEPT);
    // One message, not three, so the shell can show it leaving.
    this.d.send({ type: "finish", item });
    await this.d.store.put("finished", this.finished);
    await this.d.store.put("inbox", [...this.inbox.values()]);
    await this.saveCards();
  }
  private lines(): InboxItem[] { return [...this.inbox.values()].map(bare); }
  private saveInbox() {
    this.d.send({ type: "inbox", inbox: this.lines() });
    return this.d.store.put("inbox", [...this.inbox.values()]);
  }
  /** The line waiting for an answer, newest first. */
  private asking() { return [...this.inbox.values()].reverse().find((i) => i.choice); }
  /** Takes the question off a line, or off all of them. What happened stays. */
  private async settleChoice(cardId?: string, done = false) {
    const open = [...this.inbox.values()].filter((i) => i.choice && (!cardId || i.cardId === cardId));
    for (const { itemId: _, ...i } of open) this.inbox.set(i.cardId, { ...i, choice: null, done: done || i.done, newAt: done ? null : i.newAt });
    if (open.length) await this.saveInbox();
  }

  // ---------- cards ----------
  private pending(cardId: string, label: string, place?: number, owner = "") {
    const c = this.cards.get(cardId);
    const order = c?.order ?? place ?? this.front();
    this.cards.set(cardId, c ? { ...c, pending: label } : { cardId, owner, colour: "gray", spec: null, pending: label, order });
    this.d.send({ type: "card.pending", cardId, label, order });
  }
  private remove(cardId: string) {
    if (!this.cards.delete(cardId)) return;
    this.d.send({ type: "card.remove", cardId });
  }
  /** Ends a pending state without a result: old content stays, an empty skeleton goes. */
  private settle(cardId: string) {
    const c = this.cards.get(cardId);
    if (!c?.pending) return;
    if (!c.spec) return this.remove(cardId);
    c.pending = null;
    this.d.send({ type: "card.settled", cardId });
  }
  private front() { return Math.min(0, ...[...this.cards.values()].map((x) => x.order)) - 1; }
  /** Without a source, it's from Tabless itself, and gray. */
  private async show(s: Source | null, cardId: string, { about, label, once, ...w }: Shown, o: { request?: string; quiet?: boolean; place?: number } = {}) {
    const from = label ?? [s?.name, about].filter(Boolean).join(" · ");
    // Jev only arranges what someone asked for. Cards that come by themselves keep the plain layout, which costs nothing.
    const spec = await compose({ ...w, label: from }, o.request ?? null, this.d.systemOne);
    const order = o.place ?? this.cards.get(cardId)?.order ?? this.front();
    await this.put({ cardId, owner: s?.id ?? "", colour: s?.colour ?? "gray", spec, pending: null, order, ...(once && { once }) }, o.quiet);
  }
  private async put(card: Card, quiet?: boolean) {
    this.cards.set(card.cardId, card);
    this.d.send({ type: "card.upsert", card: bare(card), ...(quiet ? { quiet } : {}) });
    await this.saveCards();
  }
  private say(cardId: string, label: string, title: string, text: string) {
    return this.show(null, cardId, { label, title, blocks: [{ type: "Prose", parts: [{ text }] }] });
  }

  // ---------- tasks ----------
  private async task<T>(s: Source, request: string, work: (b: Browse) => Promise<T>, o: { background?: boolean; taskId?: string } = {}): Promise<T> {
    const taskId = o.taskId ? `${s.id}-${o.taskId}` : `task-${id()}`;
    const t = new Task({ taskId, request, colour: s.colour, status: "running", background: !!o.background, startedAt: this.d.now(), steps: [], pages: [] });
    this.tasks.delete(taskId);
    this.tasks.set(taskId, t.state);
    this.d.send({ type: "task.start", task: t.state });
    let running = true;
    const frames = (async () => {
      while (running) {
        await new Promise((r) => setTimeout(r, this.d.frameMs));
        if (running && t.active) await this.frame(t, t.active);
      }
    })();
    try {
      const out = await work({
        open: (url, how) => this.open(t, url, how),
        call: (page, tool, args, label, shown) => this.call(t, page, tool, args, label, shown),
        step: (label) => this.step(t, label),
      });
      t.state.status = "done";
      return out;
    } catch (e) {
      t.state.status = "failed";
      const last = t.state.steps.at(-1);
      this.step(t, reason(e), { pageId: last?.pageId ?? null, failed: true });
      throw e;
    } finally {
      running = false;
      await frames;
      for (const p of t.pages.values()) { await this.frame(t, p.pageId); p.open = false; }
      if (t.pages.size) await this.d.browser.closeTask({ taskId }).catch(() => {});
      for (const p of t.pages.values()) this.d.send({ type: "task.page", taskId, page: { ...p, frame: null } });
      this.d.send({ type: "task.status", taskId, status: t.state.status });
      await this.fileTask(t.state);
    }
  }
  private async fileTask(t: TaskState) {
    await this.d.store.put(`task:${t.taskId}`, t);
    // Keep the last dozen; the tabs are a recent history, not an archive.
    const finished = [...this.tasks.values()].filter((x) => x.status !== "running");
    for (const old of finished.slice(0, Math.max(0, finished.length - 12))) {
      this.tasks.delete(old.taskId);
      await this.d.store.put(`task:${old.taskId}`, undefined);
    }
    await this.d.store.put("tasks", [...this.tasks.keys()]);
  }
  private async frame(t: Task, pageId: string) {
    const png = await this.d.browser.thumbnail({ pageId }).catch(() => null);
    const page = t.pages.get(pageId);
    if (!png || !page || page.frame === png) return;
    page.frame = png;
    this.d.send({ type: "task.frame", taskId: t.state.taskId, pageId, png });
  }
  private step(t: Task, label: string, o: Partial<Step> = {}) {
    const step: Step = { taskId: t.state.taskId, pageId: t.active, label, ...o };
    t.state.steps.push(step);
    this.d.send({ type: "task.step", step });
  }
  private async open(t: Task, url: string, { as, adds }: { as?: string; adds?: boolean } = {}) {
    const u = new URL(url), site = as ?? hostOf(url);
    this.step(t, `Opening ${site}`);
    const { pageId, title } = await this.d.browser.openPage({ taskId: t.state.taskId, url });
    // Only host and path are kept: a tracking number or other value in the query never reaches the tabs.
    const page: PageState = { pageId, url: site + (u.pathname === "/" ? "" : u.pathname), title, frame: null, open: true };
    t.pages.set(pageId, page);
    t.state.pages.push(page);
    t.active = pageId;
    this.d.send({ type: "task.page", taskId: t.state.taskId, page });
    this.step(t, adds ? "Adding tools to page" : "Finding tools on page");
    const tools = await this.d.browser.listTools({ pageId });
    if (!tools.length) throw new Error(`${site} loaded, but no tools could be added to it`);
    return pageId;
  }
  private async call<T>(t: Task, pageId: string, tool: string, args: Record<string, unknown>, label: string, shown = ""): Promise<T> {
    this.step(t, label, { pageId, tool, args: shown });
    const r = await this.d.browser.callTool({ pageId, tool, args });
    if (!r.ok) throw new Error(r.error);
    return r.result as T;
  }

  // ---------- approvals ----------
  private async setPlan(plan: Memory["plan"]) {
    this.memory.plan = plan;
    await this.saveMemory();
  }
  /** Nothing is sent here: it only puts the approval bar up. */
  private async propose(s: Source, cardId: string, { id: itemId, day, time, question, fields }: Offer) {
    for (const p of this.proposals.values()) this.closeProposal(p.proposalId);
    // A question about some other plan is out of date.
    const { plan } = this.memory;
    if (plan?.owner !== s.id || plan.id !== itemId) await this.settleChoice();
    this.putUp({ proposalId: `p-${id()}`, cardId, question, fields, owner: s.id, itemId });
    await this.setPlan({ id: itemId, day, time, owner: s.id, cardId });
    await this.saveProposals();
  }
  private putUp(p: Waiting) {
    this.proposals.set(p.proposalId, p);
    this.d.send({ type: "proposal", proposal: bare(p) });
  }
  private closeProposal(proposalId: string) {
    if (this.proposals.delete(proposalId)) this.d.send({ type: "proposal.closed", proposalId });
  }
  /** Reads it again, then puts the approval bar up. */
  private async offer(s: Source, cardId: string, itemId: string) {
    if (!s.offers) throw new Error(`${s.name} has nothing to approve`);
    this.pending(cardId, "Checking", undefined, s.id);
    try { await this.propose(s, cardId, await s.offers.check(itemId)); }
    finally { this.settle(cardId); }
  }
  /** Changing the plan only swaps what waits for approval. */
  async answer(cardId: string, change: boolean) {
    const { itemId, choice, owner } = this.inbox.get(cardId) ?? {}, s = this.source(owner ?? "");
    if (!choice || !itemId || !s) return;
    await this.settleChoice(cardId, true);
    if (!change) return;
    // The old one can't be approved by accident while the new one is checked, and comes back if that fails.
    const old = [...this.proposals.values()];
    for (const p of old) this.closeProposal(p.proposalId);
    try { await this.offer(s, cardId, itemId); }
    catch (e) {
      for (const p of old) this.putUp(p);
      await this.saveProposals();
      this.d.send({ type: "notice", text: `${reason(e)}.` });
    }
  }
  async approve(proposalId: string) {
    const p = this.proposals.get(proposalId), s = this.source(p?.owner ?? "");
    if (!p || !s?.offers) return;
    this.closeProposal(proposalId);
    await this.saveProposals();
    await this.settleChoice();
    this.pending(p.cardId, s.offers.doing, undefined, s.id);
    try {
      const { shown, told } = await s.offers.commit(p.itemId);
      if (this.watches.delete(key({ source: s.id, id: p.itemId }))) await this.saveWatches();
      await this.setPlan(null);
      await this.show(s, p.cardId, shown);
      // The card goes, so the line keeps what someone might need later.
      await this.finish(p.cardId, { source: s.name, colour: s.colour, ...told });
    } catch (e) {
      this.settle(p.cardId);
      this.d.send({ type: "notice", text: `${s.offers.failed}. ${reason(e)}.` });
    }
  }
  async cancel(proposalId: string) {
    this.closeProposal(proposalId);
    await this.saveProposals();
    // With no plan left there's nothing to choose between, so the line just says what it says.
    await this.setPlan(null);
    await this.settleChoice();
  }

  // ---------- watching ----------
  // Plain comparisons, all of them: nothing here asks a model.
  private async watch(s: Source, watchId: string, before: string | null = null, wait = this.every(s)) {
    const w: Watch = { source: s.id, id: watchId, before, nextAt: this.d.now() + wait };
    this.watches.set(key(w), w);
    await this.saveWatches();
  }
  private every(s?: Source) { return this.d.watchMs * (s?.every ?? 1); }
  async alarm() {
    for (const w of [...this.watches.values()].filter((x) => x.nextAt <= this.d.now() + 50)) {
      const s = this.source(w.source);
      if (!s?.check) { this.watches.delete(key(w)); continue; }
      try { w.before = await s.check(w); }
      // The reason can name a page or a value, so only the source is logged.
      catch { console.warn("watch failed:", w.source); }
      w.nextAt = this.d.now() + this.every(s);
    }
    await this.saveWatches();
  }

  // ---------- what a source can use ----------
  private host(self: () => Source): Host {
    const agent = this;
    return {
      get deps() { return agent.d; },
      task: (request, work, o) => this.task(self(), request, work, o),
      look: (at) => look(this.d.browser, `look-${self().id}-${id()}`, at),
      show: (cardId, shown, o) => this.show(self(), cardId, shown, o),
      say: (cardId, about, title, text) => this.show(self(), cardId, { about, title, blocks: [{ type: "Prose", parts: [{ text }] }] }),
      failed: (cardId, about, e) => this.show(self(), cardId, { about, title: "This didn't load", blocks: [{ type: "Prose", parts: [{ text: `${reason(e)}. Ask again to retry.` }] }] }),
      pending: (cardId, label, place) => this.pending(cardId, label, place, self().id),
      settle: (cardId) => this.settle(cardId),
      card: (cardId) => this.cards.get(cardId),
      cards: () => [...this.cards.values()].filter((c) => c.owner === self().id),
      put: (card) => this.put({ ...this.cards.get(card.cardId), ...card, owner: self().id }),
      note: (told) => this.note(self(), told),
      arrive: (told, slot) => this.arrive(self(), told, slot),
      withdraw: async (cardId) => { this.remove(cardId); this.inbox.delete(cardId); await this.saveInbox(); await this.saveCards(); },
      has: (cardId) => this.inbox.has(cardId),
      seen: (cardId) => this.seen(cardId),
      finished: (cardId) => this.finished.find((f) => f.cardId === cardId),
      plan: (slot, cardId = "") => this.setPlan(slot && { id: slot.id, day: slot.day, time: slot.time, owner: self().id, cardId }),
      planned: (itemId) => this.memory.plan?.owner === self().id && this.memory.plan.id === itemId,
      offer: (cardId, itemId) => {
        // Taking what a line offers answers it.
        const line = this.inbox.get(cardId);
        return line?.choice && line.itemId === itemId ? this.answer(cardId, true) : this.offer(self(), cardId, itemId);
      },
      propose: (cardId, offer) => this.propose(self(), cardId, offer),
      drop: async (itemId) => {
        const asked = [...this.proposals.values()].filter((p) => p.owner === self().id && p.itemId === itemId);
        for (const p of asked) this.closeProposal(p.proposalId);
        if (asked.length) await this.saveProposals();
        return asked.length > 0;
      },
      watch: (watchId, before, wait) => this.watch(self(), watchId, before, wait),
      unwatch: async (watchId) => { this.watches.delete(key({ source: self().id, id: watchId })); await this.saveWatches(); },
      watching: () => [...this.watches.values()].filter((w) => w.source === self().id),
      recheck: async (watchId, before) => { await this.watch(self(), watchId, before, 0); await this.alarm(); },
      memory: (initial) => (this.memory.of[self().id] ??= initial) as typeof initial,
      save: () => this.saveMemory(),
      notice: (text) => this.d.send({ type: "notice", text }),
      send: (m) => this.d.send(m),
      setup: (s) => this.setup(s),
      use: (d) => { Object.assign(this.d, d); },
      trouble: (c, text) => this.trouble(c, text),
    };
  }

  // ---------- before the shell opens ----------
  warm() { return (this.warming ??= this.memory.warmed ? this.resume() : this.build()); }
  private async resume() { await Promise.all(this.sources.map((s) => s.resume?.())); }
  private async build() {
    // A new card goes in front, so the first source goes last.
    await Promise.all([...this.sources].reverse().map(async (s) => { try { await s.start?.(); } catch (e) { console.warn("start failed:", s.id, reason(e)); } }));
    await this.resume();
    this.memory.warmed = true;
    await this.saveMemory();
  }
  /** Someone opened the page. */
  async opened() { await this.warm(); for (const s of this.sources) await s.opened?.(); }

  // ---------- commands ----------
  private remember(user: string, assistant: string) {
    this.memory.history = [...this.memory.history, { role: "user", content: user } as const, { role: "assistant", content: assistant } as const].slice(-8);
    void this.saveMemory();
  }
  private context() { return [`Today is ${new Date(this.d.now()).toDateString()}.`, ...this.sources.map((s) => s.context?.())].filter(Boolean).join("\n"); }
  private get can() { return `I can ${list(this.sources.map((s) => s.can))}.`; }

  async command(commandId: string, text: string) {
    const asking = this.asking(), change = asking ? yesOrNo(text) : null;
    if (asking && change !== null) return this.answer(asking.cardId, change);
    const temp = `ask-${commandId}`;
    this.pending(temp, text);
    const later = new Map<string, { from: Source; show: NonNullable<Outcome["show"]> }>(), ask: Ask = { text, memo: {} };
    let said: string | undefined;
    const run = async ({ name, args }: Use): Promise<{ data: unknown; final: boolean }> => {
      const from = this.sources.find((s) => s.tools?.some((t) => t.name === name)), tool = from?.tools?.find((t) => t.name === name);
      if (!from || !tool) return { data: { error: "Unknown tool" }, final: false };
      if (!tool.holds) this.settle(temp);
      const { data, show, done, said: told } = await tool.run(args, ask);
      if (done) for (const [n, l] of later) if (l.from === from) later.delete(n);
      said = told ?? said;
      if (show) later.set(name, { from, show });
      return { data, final: !!done };
    };
    try {
      const tools = this.sources.flatMap((s) => s.tools ?? []);
      let titles: Record<string, string> = {}, answer: { title: string; text: string } | null = null, used: Use[] = [];
      if (this.d.chat) {
        ({ titles, answer, used } = await planWithModel(this.d.chat, text, this.context(), this.memory.history, run, { tools, rules: this.sources.flatMap((s) => s.rules ?? []), can: this.can }));
      } else {
        const u = planByRules(text, tools);
        if (u) { used = [u]; await run(u); }
        else answer = { title: "This needs a planning model", text: `Without a model, only plain requests work. ${this.can} Connect OpenRouter under Set up connections for the rest.` };
      }
      for (const [name, { show }] of later) await show(titles[name]);
      if (answer) await this.say(`answer-${commandId}`, "Answer", answer.title, answer.text || answer.title);
      if (!answer && !used.length) await this.say(`answer-${commandId}`, "Answer", "I can't do that yet", this.can);
      this.remember(text, answer?.text || said || Object.values(titles).join(". ") || `Done: ${used.map((u) => u.name).join(", ")}`);
    } catch (e) {
      await this.say(`answer-${commandId}`, "Couldn't finish", text, `${reason(e)}. Try again.`);
    } finally {
      this.settle(temp);
    }
  }

  /** A press inside a card. Only the source that made the card can act on it. */
  async action(cardId: string, action: string, params: Record<string, unknown>) {
    const actions = this.source(this.cards.get(cardId)?.owner ?? "")?.actions;
    if (!actions || !Object.hasOwn(actions, action)) return;
    try { await actions[action]!(params, cardId); }
    catch (e) { this.d.send({ type: "notice", text: `${reason(e)}.` }); }
  }
  async dismiss(cardId: string) {
    this.source(this.cards.get(cardId)?.owner ?? "")?.dismissed?.(cardId);
    if (this.memory.plan?.cardId === cardId) await this.setPlan(null);
    this.remove(cardId);
    const line = this.inbox.get(cardId);
    if (line) await this.finish(cardId, line);
    else await this.saveCards();
  }
  /** From the test panel. */
  private async trial(trialId: string) {
    const [sourceId = "", name = ""] = trialId.split("."), all = this.source(sourceId)?.trials;
    if (all && Object.hasOwn(all, name)) await all[name]!.run();
  }

  async handle(m: Exclude<ToAgent, { type: "tool.result" | Settings }>) {
    switch (m.type) {
      case "command": return this.command(m.id, m.text);
      case "approve": return this.approve(m.proposalId);
      case "cancel": return this.cancel(m.proposalId);
      case "action": return this.action(m.cardId, m.action, m.params);
      case "seen": return this.seen(m.cardId);
      case "dismiss": return this.dismiss(m.cardId);
      case "inbox.answer": return this.answer(m.cardId, m.change);
      case "simulate": return this.trial(m.id);
      default: for (const s of this.sources) await (s.on?.[m.type] as ((x: typeof m) => unknown) | undefined)?.(m);
    }
  }
}
const key = (w: Pick<Watch, "source" | "id">) => `${w.source}/${w.id}`;

/** A short yes or no to the choice on screen. Anything longer, or a question, is a request of its own. */
export function yesOrNo(text: string): boolean | null {
  const t = text.toLowerCase().replaceAll("’", "'").trim();
  if (t.endsWith("?") || t.split(/\s+/).length > 7 || /\b(what|when|which|how|who|where|show|find|play|open|check|cancel)\b/.test(t)) return null;
  if (/^(no|nope|nah|keep|stay|stick)\b/.test(t)) return false;
  return /^(yes|yeah|yep|yup|sure|ok|okay|switch|change|take it|do it|let's (switch|do it|do that))\b/.test(t) ? true : null;
}
