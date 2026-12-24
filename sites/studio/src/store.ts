import { studioClasses, WATCHED_CLASS, type StudioClass } from "@tabless/fixtures";

/** How long after a reset a spot opens in the watched class. */
export const OPENS_AFTER_MS = 40_000;
export interface StudioState { classes: StudioClass[]; opensAt: number | null }

export const freshState = (now: number): StudioState => ({ classes: studioClasses(), opensAt: now + OPENS_AFTER_MS });

/** Someone cancels: the watched class goes from full to one spot. */
export function openSpot(s: StudioState): StudioState {
  return { opensAt: null, classes: s.classes.map((c) => (c.id === WATCHED_CLASS && c.booked >= c.capacity && !c.mine ? { ...c, booked: c.capacity - 1 } : c)) };
}
/** Someone else takes the open spot. */
export function fillSpot(s: StudioState): StudioState {
  return { opensAt: null, classes: s.classes.map((c) => (c.id === WATCHED_CLASS && !c.mine ? { ...c, booked: c.capacity } : c)) };
}
export const tick = (s: StudioState, now: number) => (s.opensAt !== null && now >= s.opensAt ? openSpot(s) : s);

export const view = (c: StudioClass) => ({
  id: c.id, name: c.name, day: c.day, time: c.time, minutes: c.minutes, instructor: c.instructor,
  price: `$${c.price}`, spotsLeft: c.capacity - c.booked, capacity: c.capacity, booked: !!c.mine,
});

export function listClasses(s: StudioState, day?: string) {
  const d = day?.trim().toLowerCase().slice(0, 3);
  return { classes: s.classes.filter((c) => !d || c.day.toLowerCase().startsWith(d)).map(view) };
}
export function classStatus(s: StudioState, id: string) {
  const c = s.classes.find((x) => x.id === id);
  if (!c) throw new Error(`No class with the id "${id}"`);
  return view(c);
}
export function bookClass(s: StudioState, id: string): { state: StudioState; result: ReturnType<typeof view> & { confirmation: string } } {
  const c = s.classes.find((x) => x.id === id);
  if (!c) throw new Error(`No class with the id "${id}"`);
  if (c.mine) throw new Error("You already booked this class");
  if (c.booked >= c.capacity) throw new Error("This class is full");
  const next = { ...c, booked: c.booked + 1, mine: true };
  return {
    state: { ...s, classes: s.classes.map((x) => (x.id === id ? next : x)) },
    result: { ...view(next), confirmation: `AP-${id.split("").reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9000, 7) + 1000}` },
  };
}
