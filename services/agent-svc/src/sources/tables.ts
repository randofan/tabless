import { booking, type Bookable } from "../booking.ts";
import { args, DAY, type Host } from "../source.ts";

interface Table extends Bookable { kitchen: string; area: string; seats: number }
const WANTED = "fri-1930-lume";

/** Restaurants. Everything a booking site needs that's its own is here; the rest is booking.ts. */
export function tables(h: Host) {
  return booking<Table>(h, {
    id: "tables", name: "Tableside", colour: "lilac", can: "find and book a table for dinner", url: () => h.deps.sites.tables!,
    thing: "table", things: "tables", spot: "table", full: "taken",
    site: { list: "find_tables", status: "table_status", book: "book_table", id: "tableId" },
    list: {
      name: "find_tables", description: "Find tables at restaurants, for one weekday or the whole week, and a number of people.",
      parameters: args({ day: { type: "string", description: "Weekday name; leave out for the whole week" }, people: { type: "number" } }),
      rule(t) {
        if (!/\b(tables?|restaurants?|dinner|reservations?)\b/i.test(t)) return null;
        const day = t.match(DAY)?.[0], people = t.match(/\bfor (\d+)\b/)?.[1];
        return { ...(day && { day: day.toLowerCase() }), ...(people && { people: Number(people) }) };
      },
    },
    words: /\b(table|restaurant|dinner)\b/i,
    detail: (t) => `${t.kitchen} in ${t.area}`,
    row: (t) => ({ detail: `${t.day.slice(0, 3)}, ${t.kitchen} in ${t.area}`, note: t.spotsLeft ? `Table for ${t.seats}` : "Taken", strong: false }),
    fields: (t) => [{ label: "Restaurant", value: t.name }, { label: "When", value: `${t.day} ${t.time}` }, { label: "Table", value: `For ${t.seats}` }],
    booked: (t) => `You have a table at ${t.name}`,
    trials: { table: { label: "A table opens at a restaurant", run: async () => { await h.deps.poke("tables", "/__reset"); await h.deps.poke("tables", "/__open"); await h.recheck(WANTED, "full"); } } },
  });
}
