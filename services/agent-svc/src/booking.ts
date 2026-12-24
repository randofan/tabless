import type { Row } from "@tabless/compose";
import { args, cap, DAY, type Host, type Outcome, type Shown, type Slot, type Source } from "./source.ts";

/** One thing to book, as a page's tools give it. */
export interface Bookable extends Slot { name: string; price?: string; spotsLeft: number; booked: boolean }

/** What makes one booking site different from another. The rest is the same for all of them. */
export interface Booking<T extends Bookable> {
  id: string;
  name: string;
  colour: Source["colour"];
  can: string;
  url(): string;
  /** What one is called: "class", "table". Cards and actions use it. */
  thing: string;
  things: string;
  /** What opens up when someone cancels: "spot", "table". */
  spot: string;
  /** What it is when it can't be had: "full", "taken". */
  full: string;
  /** The page's own tools, and what they call the id. */
  site: { list: string; status: string; book: string; id: string };
  /** What the planner calls to list them. */
  list: { name: string; description: string; parameters?: object; rule(text: string): Record<string, unknown> | null };
  /** Words that mean this site when someone asks to book. */
  words: RegExp;
  detail(x: T): string;
  row?(x: T): Partial<Row>;
  fields?(x: T): { label: string; value: string }[];
  /** "You're booked for reformer pilates" */
  booked(x: T): string;
  /** Watched from the start. */
  watched?: string;
  trials?: Source["trials"];
}

/** A site where you pick a time and book it: lists what's free, watches what's full, and books once approved. */
export function booking<T extends Bookable>(h: Host, b: Booking<T>) {
  const Things = cap(b.things), one = { [b.site.id]: { type: "string" } }, when = (x: Slot) => `${x.day} ${x.time}`, arg = (id: string) => ({ [b.site.id]: id });
  const cardOf = (id: string) => `${b.thing}-${id}`;
  const read = <R>(request: string, tool: string, a: Record<string, unknown>, label: string, shown: string, o: { background?: boolean; taskId?: string } = {}) =>
    h.task(request, async (t) => t.call<R>(await t.open(b.url(), { as: b.name }), tool, a, label, shown), o);
  const list = async (request: string, a: Record<string, unknown>, o?: { background?: boolean; taskId?: string }) =>
    (await read<Record<string, T[]>>(request, b.site.list, a, typeof a.day === "string" ? `Reading ${a.day} ${b.things}` : `Reading the week's ${b.things}`, Object.values(a).join(", "), o))[b.things] ?? [];

  /** The free one whose name or time best matches the request. */
  function best(text: string, all: T[]) {
    const words = new Set(text.toLowerCase().split(/[^a-z0-9:]+/));
    const score = (x: T) => `${x.name} ${x.time}`.toLowerCase().split(/[^a-z0-9:]+/).filter((w) => words.has(w) || (/:00$/.test(w) && words.has(w.slice(0, -3)))).length;
    return all.filter((x) => x.spotsLeft > 0 && !x.booked).sort((p, q) => score(q) - score(p))[0];
  }
  /** The one a plain request like "book the thursday 8:15 mat class" means. */
  function match(text: string, all: T[]) {
    const t = text.toLowerCase(), day = t.match(DAY)?.[0].slice(0, 3), hour = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/), words = (x: T) => x.name.toLowerCase().split(" ");
    // A word every name has, such as "pilates", tells nothing.
    const telling = (w: string) => w.length > 2 && !all.every((x) => words(x).includes(w)) && t.split(/\W+/).includes(w);
    const anyNamed = all.some((x) => words(x).some(telling));
    const fits = all.filter((x) => (!day || x.day.toLowerCase().startsWith(day)) && (!hour || x.time.startsWith(`${hour[1]}:${hour[2] ?? ""}`)) && (!anyNamed || words(x).some(telling)));
    return fits.find((x) => x.spotsLeft > 0) ?? fits[0];
  }
  const row = (x: T, picked: boolean): Row => {
    const [figure, unit] = x.time.split(" "), free = x.spotsLeft > 0;
    return {
      id: x.id, figure, unit, main: x.name, detail: [x.day.slice(0, 3), [b.detail(x), x.price].filter(Boolean).join(", ")].filter(Boolean).join(" "),
      note: free ? `${x.spotsLeft} left` : cap(b.full), strong: free && x.spotsLeft <= 2, picked,
      button: { text: free ? "Book" : cap(b.full), label: free ? `Book ${x.time}` : `${x.time} is ${b.full}`, action: "book", params: arg(x.id), off: !free },
      ...b.row?.(x),
    };
  };
  function card(cardId: string, all: T[], title: string, pick?: string, o: { request?: string; quiet?: boolean } = {}) {
    // Ones already booked aren't choices any more.
    const rows = all.filter((x) => !x.booked).slice(0, 8);
    if (!rows.length) return h.say(cardId, Things, `No ${b.things} to book`, `There are no other ${b.things} on that day.`);
    const first = (rows.find((x) => x.id === pick && x.spotsLeft > 0) ?? rows.find((x) => x.spotsLeft > 0) ?? rows[0]!).id;
    return h.show(cardId, { about: Things, title, blocks: [{ type: "Rows", rows: rows.map((x) => row(x, x.id === first)) }] }, o);
  }
  const offer = (x: T) => {
    if (x.booked) throw new Error(`You already booked this ${b.thing}`);
    if (x.spotsLeft < 1) throw new Error(`This ${b.thing} is ${b.full}`);
    return { id: x.id, day: x.day, time: x.time, question: `Book this ${b.thing}?`, fields: b.fields?.(x) ?? [{ label: cap(b.thing), value: x.name }, { label: "When", value: when(x) }, ...(x.price ? [{ label: "Price", value: x.price }] : [])] };
  };
  const status = (id: string) => ({ url: b.url(), tool: b.site.status, args: arg(id) });

  return {
    id: b.id, name: b.name, colour: b.colour, can: b.can,
    rules: [`book_${b.thing} only when they ask to book.`],
    context: () => `${b.name}: ${b.things} to book. Watching: ${h.watching().filter((w) => w.before !== "open").map((w) => w.id).join(", ") || "nothing"}.`,
    tools: [
      {
        name: `book_${b.thing}`, description: `Ask the person to approve booking one ${b.thing}. Nothing is booked until they approve. Get the ${b.site.id} from ${b.list.name} first.`, parameters: args(one, [b.site.id]),
        rule: (t) => (/\b(book|reserve)\b/i.test(t) && b.words.test(t) ? { text: t } : null),
        async run(a, ask): Promise<Outcome> {
          const all = (ask.memo[b.id] as T[] | undefined) ?? await list(ask.text, {}), id = a[b.site.id];
          const x = id ? all.find((y) => y.id === id) : match(String(a.text ?? ""), all);
          if (!x) return { data: { error: `No ${b.thing} matches. Call ${b.list.name} to get the ids.` } };
          await h.propose(h.card(cardOf(x.id)) ? cardOf(x.id) : `booking-${x.id}`, offer(x));
          return { data: { waiting: "for approval" }, done: true };
        },
      },
      {
        name: `watch_${b.thing}`, description: `Watch a full ${b.thing} in the background and say when a ${b.spot} opens. Get the ${b.site.id} from ${b.list.name} first.`, parameters: args(one, [b.site.id]),
        async run(a, ask) {
          const id = String(a[b.site.id]), x = (ask.memo[b.id] as T[] | undefined)?.find((y) => y.id === id);
          await h.watch(id, null, 500);
          // Nothing to do until it opens, so it's said once and leaves no card.
          h.notice(`Watching ${x ? when(x) : `that ${b.thing}`}. It'll be in your inbox when a ${b.spot} opens.`);
          return { data: { watching: true }, done: true };
        },
      },
      {
        name: b.list.name, description: b.list.description, parameters: b.list.parameters ?? args({ day: { type: "string", description: "Weekday name; leave out for the whole week" } }), rule: b.list.rule, holds: true,
        async run(a, ask) {
          const all = await list(ask.text, a), day = typeof a.day === "string" ? a.day : undefined;
          ask.memo[b.id] = all;
          return {
            data: { [b.things]: all },
            async show(title) {
              const cardId = `${b.things}-${(day ?? "week").toLowerCase()}`, first = best(ask.text, all);
              await card(cardId, all, title || (day ? `${cap(day)} ${b.things}` : `This week's ${b.things}`), first?.id, { request: ask.text });
              // Asking about a day is a plan. A whole week isn't.
              if (day && first) await h.plan(first, cardId);
            },
          };
        },
      },
    ],
    actions: { book: (p, cardId) => h.offer(cardId, String(p[b.site.id])) },
    offers: {
      check: async (id) => offer(await read<T>(`Check the ${b.thing} before booking`, b.site.status, arg(id), `Checking the ${b.thing}`, id, { background: true, taskId: "check" })),
      async commit(id) {
        const x = await read<T & { confirmation: string }>(`Book the ${b.thing}`, b.site.book, arg(id), `Booking the ${b.thing}`, id);
        const facts = [{ label: x.name, value: when(x) }, { label: cap(b.thing), value: b.detail(x) }, ...(x.price ? [{ label: "Price", value: x.price }] : []), { label: "Confirmation", value: x.confirmation }];
        const shown: Shown = { about: Things, title: `You're booked for ${when(x)}`, status: { tone: "good", word: "Booked" }, blocks: [{ type: "Facts", facts }] };
        return { shown, told: { text: b.booked(x), detail: [when(x), x.price, `confirmation ${x.confirmation}`].filter(Boolean).join(", ") } };
      },
      doing: "Booking",
      failed: `The ${b.thing} wasn't booked`,
    },
    async start() { if (b.watched) await h.watch(b.watched, null, 500); },
    async check(w) {
      const x = await h.look<T>(status(w.id)), now = x.spotsLeft > 0 ? "open" : "full", cardId = cardOf(w.id);
      if (x.booked) await h.unwatch(w.id);
      else if (now === "open" && w.before !== "open") {
        const all = await list(`Watch ${when(x)} ${x.name.toLowerCase()}`, { day: x.day }, { background: true, taskId: `watch-${w.id}` });
        await card(cardId, [x, ...all.filter((y) => y.id !== x.id && y.spotsLeft > 0)], `${cap(b.spot)} opened ${when(x)}`, x.id, { quiet: true });
        await h.arrive({ cardId, text: `A ${b.spot} opened ${when(x)}`, detail: [`${x.name} ${b.detail(x)}`, x.price, `${x.spotsLeft} left`].filter(Boolean).join(", ") }, x);
      } else if (now === "full" && w.before === "open" && h.has(cardId)) {
        // Someone else took it. There's nothing left to do about it, so nothing about it stays on the page.
        if (await h.drop(x.id)) h.notice(`Someone else took the ${when(x)} ${b.spot}. You'll hear if another opens.`);
        if (h.planned(x.id)) await h.plan(null);
        await h.withdraw(cardId);
      }
      return now;
    },
    trials: b.trials ?? {},
    watch: (id: string) => h.watch(id, null, 500),
  } satisfies Source & Record<string, unknown>;
}
