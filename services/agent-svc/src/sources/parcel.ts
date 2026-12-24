import type { Tracking } from "@tabless/adapters";
import { args, type Host, type Source } from "../source.ts";

const PACKAGE = "package-headphones", REQUEST = "Check on the headphones";
const DELIVERED = /deliver(ed|y complete)/i, WRONG = /exception|fail|return|lost|cancel/i, LATE = /delay|held|hold|attempt/i;

/** The headphones. They're on the page once there's something to do about them: fetch them, or chase them. */
export function parcel(h: Host) {
  const carrier = () => h.deps.carrier, mark = (d: Tracking) => `${d.status} ${d.events[0]?.time ?? ""}`;
  // The number is only ever in the address and the tool's arguments. It never goes to a model, a log or the shell.
  const page = () => {
    const { name, url, number } = carrier();
    return { url: name === "UPS" ? `https://www.ups.com/track?loc=en_US&tracknum=${encodeURIComponent(number)}&requester=ST/trackdetails` : `${url}?number=${encodeURIComponent(number)}`, tool: "track_package", args: { number } };
  };
  const track = (request: string, background = false) => h.task(request, async (b) => {
    const { url, tool, args } = page();
    const data = await b.call<Tracking>(await b.open(url, { adds: true, ...(carrier().name !== "UPS" && { as: carrier().name }) }), tool, args, "Reading tracking status", `${args.number.slice(0, 2)}…`);
    // Whatever was just read isn't news, and a package that arrived is done moving.
    await (DELIVERED.test(data.status) ? h.unwatch(PACKAGE) : h.watch(PACKAGE, mark(data)));
    return data;
  }, { background });
  const line = (d: Tracking) => {
    if (DELIVERED.test(d.status)) return { cardId: PACKAGE, text: "Your headphones were delivered", detail: [d.location, d.deliveredAt].filter(Boolean).join(", ") };
    if (WRONG.test(d.status) || LATE.test(d.status)) return { cardId: PACKAGE, text: "Your headphones are held up", detail: `${carrier().name} says: ${d.status}` };
    return null;
  };
  const card = async (d: Tracking, o: { title?: string; request?: string; quiet?: boolean } = {}) => {
    const told = line(d);
    if (told) await h.note(told);
    const { status, events, ...data } = d, tone = WRONG.test(status) ? "critical" : LATE.test(status) ? "warning" : "good";
    const plain = DELIVERED.test(status) && d.deliveredAt ? `Arrived ${d.deliveredAt.replace(/,? \d{4}/, "")}` : status;
    await h.show(PACKAGE, {
      about: "Headphones", title: o.title || plain, data: { ...data },
      ...(status.length <= 24 && { status: { tone, word: status } }),
      ...(events.length ? { blocks: [{ type: "Timeline", events: events.slice(0, 8).map((e) => ({ label: e.label, time: e.time, place: e.place ?? null })) }] } : {}),
    }, o);
  };
  return {
    id: "parcel", get name() { return carrier().name; }, colour: "amber", can: "check your package",
    every: 90,
    context: () => `Saved package: headphones, with ${carrier().name}.`,
    tools: [{
      name: "track_package", description: "Look up a saved package on its carrier's site. Saved packages: headphones.",
      parameters: args({ package: { type: "string", enum: ["headphones"] } }, ["package"]),
      rule: (t) => (/\b(headphones?|package|parcel|deliver\w*|arriv\w*|track)\b/i.test(t) ? { package: "headphones" } : null),
      async run(_, { text }) {
        h.pending(PACKAGE, "Checking your package");
        try { const data = await track(text); return { data, show: (title) => card(data, { title, request: text }) }; }
        catch (e) { h.settle(PACKAGE); throw e; }
      },
    }],
    async start() {
      h.pending(PACKAGE, "Checking your package");
      try { const d = await track(REQUEST, true); await (line(d) ? card(d) : h.settle(PACKAGE)); }
      catch (e) { await h.failed(PACKAGE, "Headphones", e); }
    },
    async check(w) {
      const d = await h.look<Tracking>(page()), told = line(d), now = mark(d);
      if (DELIVERED.test(d.status)) await h.unwatch(PACKAGE);
      if (w.before !== null && w.before !== now && told) { await card(d, { quiet: true }); await h.arrive(told); }
      return now;
    },
    // As if the last look had found something else.
    trials: { delivered: { label: "A package is delivered", run: () => h.recheck(PACKAGE, "something else") } },
  } satisfies Source;
}
