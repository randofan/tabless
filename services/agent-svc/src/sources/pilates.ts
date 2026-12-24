import { STUDIO_NAME, WATCHED_CLASS } from "@tabless/fixtures";
import { booking, type Bookable } from "../booking.ts";
import { DAY, type Host } from "../source.ts";

interface Class extends Bookable { instructor: string; capacity: number }

export function pilates(h: Host) {
  const url = () => h.deps.sites.studio!, poke = (path: string) => h.deps.poke("studio", path);
  const opens = async () => { await poke("/__reset"); await poke("/__open"); };
  return booking<Class>(h, {
    id: "pilates", name: STUDIO_NAME, colour: "rose", can: "find and book pilates classes", url,
    thing: "class", things: "classes", spot: "spot", full: "full",
    site: { list: "list_classes", status: "class_status", book: "book_class", id: "classId" },
    list: {
      name: "list_classes", description: "List classes at the person's pilates studio, for one weekday or the whole week, with times, prices and spots left.",
      rule: (t) => { const day = t.match(DAY)?.[0]; return /\b(class(es)?|pilates|studio|reformer|mat|tower)\b/i.test(t) ? (day ? { day: day.toLowerCase() } : {}) : null; },
    },
    words: /./,
    detail: (c) => `with ${c.instructor}`,
    row: (c) => ({ places: { open: c.spotsLeft, of: c.capacity } }),
    booked: (c) => `You're booked for ${c.name.toLowerCase()}`,
    watched: WATCHED_CLASS,
    trials: {
      spot: { label: "A class spot opens", run: async () => { await opens(); await h.plan(null); await h.recheck(WATCHED_CLASS, "full"); } },
      choice: { label: "A spot that could change your plan", run: async () => {
        await opens();
        const { classes } = await h.look<{ classes: Class[] }>({ url: url(), tool: "list_classes", args: { day: "Friday" } });
        await h.plan(classes[0] ?? null);
        await h.recheck(WATCHED_CLASS, "full");
      } },
      taken: { label: "Someone takes the spot", run: async () => { await poke("/__fill"); await h.recheck(WATCHED_CLASS, "open"); } },
    },
  });
}
